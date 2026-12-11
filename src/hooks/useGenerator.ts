import { useRef, useCallback, useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import type {
  WebAppGenerator,
  GeneratorEvents,
  UserInstructionSource,
  PreparedUserInstruction,
  PreparedUserInstructionBatch,
} from "../lib/ai/generator";
import {
  captureConversationIdentity,
  isConversationIdentityCurrent,
  type ConversationIdentity,
} from "../lib/conversation/branches";
import { DEFAULT_TITLE, useConversationStore } from "../store/conversation";
import { useSettingsStore } from "../store/settings";
import { findWithdrawableUserMessageIndex } from "../lib/utils/merge-messages";
import { createSnapshotForCurrentState } from "../lib/utils/snapshot-helpers";
import type {
  Message,
  Conversation,
  ProjectFiles,
  AISettings,
  Attachment,
  GeneratorRunState,
  StructuredGenerationError,
} from "../types";
import { useFileOperations } from "./useFileOperations";
import { useTitleAndCompression } from "./useTitleAndCompression";
import { projectTitleFromHTML } from "../lib/utils/project-title";
import {
  classifyGenerationError,
  formatGenerationErrorMessage,
} from "../lib/ai/generation-error";
import {
  cancelPendingToolCalls,
  findPendingToolCall,
} from "../lib/ai/run-guard";
import { getT } from "../i18n";
import {
  hydrateMessageAttachments,
  resolveAttachmentsForModel,
  toAttachmentRef,
} from "../lib/attachments/store";
import {
  sanitizeToolExecutionOutputForHistory,
  sanitizeToolResultForHistory,
  serializeToolArgumentsForHistory,
} from "../lib/utils/message-security";
import {
  messagesForConversationContinuation,
  removeErrorMessages,
} from "../lib/ai/conversation-context";
import { staticProjectError } from "../lib/static-profile";
import { publishStaticSnapshot } from "../lib/project-runtime/static-snapshot";
import {
  generationStopMessages,
  type GenerationUsage,
} from "../lib/ai/operation-budget";
import { buildCustomSystemPromptSection } from "../lib/ai/custom-system-prompt";
import { appendBufferedAssistantOutput } from "../lib/utils/stream-output";
import {
  createAdaptiveOutputScheduler,
  type AdaptiveOutputScheduler,
} from "../lib/utils/adaptive-output";
import { createHostProjectPermissionSession } from "../lib/security/project-permission-host";
import {
  publishProjectPermissionAuthority,
  registerProjectPermissionSession,
  useProjectPermissionStore,
} from "../store/project-permission";

interface UseGeneratorOptions {
  settings: AISettings;
  setMessages: Dispatch<SetStateAction<Message[]>>;
  setFiles: Dispatch<SetStateAction<ProjectFiles>>;
  setIsGenerating: Dispatch<SetStateAction<boolean>>;
}

async function getMessagesForAPI(conv: Conversation): Promise<Message[]> {
  return hydrateMessageAttachments(
    cancelPendingToolCalls(messagesForConversationContinuation(conv)),
  );
}

export interface WithdrawnUserDraft {
  content: string;
  attachments: Attachment[];
}

function userMessageTextForDraft(message: Message): string {
  if (typeof message.content === "string") return message.content;
  if (!Array.isArray(message.content)) return "";
  return message.content
    .filter(
      (
        part,
      ): part is Extract<(typeof message.content)[number], { type: "text" }> =>
        part.type === "text" && !part.text.startsWith("[File: "),
    )
    .map((part) => part.text)
    .join("\n");
}

export interface GenerationActivity {
  conversationId: string;
  phase:
    | "preparing"
    | "responding"
    | "reading"
    | "writing"
    | "checking"
    | "repairing"
    | "retrying"
    | "completed"
    | "partial"
    | "stopped"
    | "failed";
  usage?: GenerationUsage;
}

export function useGenerator({
  settings,
  setMessages,
  setFiles,
  setIsGenerating,
}: UseGeneratorOptions) {
  const generatorRef = useRef<WebAppGenerator | null>(null);
  const outputSchedulerRef = useRef<AdaptiveOutputScheduler | null>(null);
  const runConversationIdRef = useRef<string | null>(null);
  const runIdentityRef = useRef<ConversationIdentity | null>(null);
  const generationRunEpochRef = useRef(0);
  const logicalRunIdRef = useRef<string | null>(null);
  const instructionSequenceRef = useRef(0);
  const [activity, setActivity] = useState<GenerationActivity>();
  const [runState, setRunState] = useState<GeneratorRunState>("idle");
  const [lastError, setLastError] = useState<StructuredGenerationError | null>(
    null,
  );
  const [lastUsage, setLastUsage] = useState<GenerationUsage>();
  const [isThinkingStreaming, setIsThinkingStreaming] = useState(false);
  const activeId = useConversationStore((state) => state.activeId);
  const activeBranch = useConversationStore((state) =>
    state.activeId
      ? state.conversations[state.activeId]?.activeBranchId
      : undefined,
  );
  const checkoutEpoch = useConversationStore((state) =>
    state.activeId
      ? state.conversations[state.activeId]?.checkoutEpoch
      : undefined,
  );

  const isCurrentGeneratorRun = useCallback((conversationId: string | null) => {
    const state = useConversationStore.getState();
    return (
      !!conversationId &&
      state.activeId === conversationId &&
      runConversationIdRef.current === conversationId &&
      !!runIdentityRef.current &&
      isConversationIdentityCurrent(
        runIdentityRef.current,
        state.conversations[conversationId],
      )
    );
  }, []);

  const invalidateGenerator = useCallback(
    (
      reason:
        | "user-stopped"
        | "conversation-switched"
        | "interrupted" = "interrupted",
    ) => {
      const id = runConversationIdRef.current;
      if (id) {
        useConversationStore.getState().cancelUserInstructions(id);
        useConversationStore
          .getState()
          .setMessagesForConversation(id, (messages) =>
            cancelPendingToolCalls(messages, reason),
          );
      }
      if (reason !== "user-stopped") setActivity(undefined);
      generationRunEpochRef.current += 1;
      generatorRef.current?.abort();
      generatorRef.current = null;
      runConversationIdRef.current = null;
      runIdentityRef.current = null;
      outputSchedulerRef.current?.clear();
      setIsThinkingStreaming(false);
      setIsGenerating(false);
    },
    [setIsGenerating],
  );

  useEffect(() => {
    if (
      runConversationIdRef.current &&
      !isCurrentGeneratorRun(runConversationIdRef.current)
    ) {
      invalidateGenerator("conversation-switched");
    }
  }, [
    activeId,
    activeBranch,
    checkoutEpoch,
    invalidateGenerator,
    isCurrentGeneratorRun,
  ]);

  useEffect(() => () => invalidateGenerator(), [invalidateGenerator]);

  const { updateFiles, deleteFile, renameFile, moveFile } = useFileOperations({
    setFiles,
    generatorRef,
  });

  const resolveEffectiveConfig = useCallback(async () => {
    return {
      apiType: settings.apiType,
      apiBaseUrl: settings.apiBaseUrl,
      apiKey: settings.apiKey,
      model: settings.model,
    };
  }, [settings]);

  const { triggerSmartTitle, compressContext } = useTitleAndCompression({
    resolveConfig: resolveEffectiveConfig,
    setIsGenerating,
    setMessages,
    localTitleOnly: true,
  });

  const clearOutputBuffers = useCallback(() => {
    outputSchedulerRef.current?.clear();
  }, []);

  const flushThinkingBuffer = useCallback(() => {
    outputSchedulerRef.current?.flush("thinking");
  }, []);

  const flushOutputBuffers = useCallback(() => {
    outputSchedulerRef.current?.flush();
  }, []);

  const appendGenerationError = useCallback(
    (
      err: unknown,
      options: { replaceExisting?: boolean; retryable?: boolean } = {},
    ): StructuredGenerationError => {
      flushOutputBuffers();
      setIsThinkingStreaming(false);
      const classified = classifyGenerationError(err);
      setLastError(classified);
      const conversationId = runConversationIdRef.current;
      if (conversationId)
        setActivity({
          conversationId,
          phase: classified.kind === "aborted" ? "stopped" : "failed",
          usage: generatorRef.current?.getLastUsage?.(),
        });
      setRunState(classified.kind === "aborted" ? "aborted" : "error");
      setMessages((prev) => [
        ...(options.replaceExisting ? removeErrorMessages(prev) : prev),
        {
          role: "assistant",
          content: formatGenerationErrorMessage(classified, getT()),
          isError: true,
          errorKind: classified.kind,
          errorRetryable: options.retryable ?? classified.retryable,
          ...(classified.status !== undefined
            ? { errorStatus: classified.status }
            : {}),
        },
      ]);
      return classified;
    },
    [flushOutputBuffers, setMessages],
  );

  const enqueueInstruction = useCallback(
    async (
      prompt: string,
      attachments: Attachment[] = [],
    ): Promise<boolean> => {
      const conversationId = runConversationIdRef.current;
      const runId = logicalRunIdRef.current;
      const epoch = generationRunEpochRef.current;
      if (
        !conversationId ||
        !runId ||
        !isCurrentGeneratorRun(conversationId) ||
        (!prompt.trim() && attachments.length === 0)
      )
        return false;
      try {
        // Validate before accepting ownership of the draft; the queue retains only references.
        if (attachments.length) await resolveAttachmentsForModel(attachments);
      } catch {
        return false;
      }
      if (
        epoch !== generationRunEpochRef.current ||
        runId !== logicalRunIdRef.current ||
        !isCurrentGeneratorRun(conversationId)
      )
        return false;
      flushOutputBuffers();
      const afterMessageIndex =
        useConversationStore.getState().conversations[conversationId]?.messages
          .length ?? 0;
      useConversationStore
        .getState()
        .setPendingUserInstructions(conversationId, (items) => [
          ...items,
          {
            id: crypto.randomUUID(),
            conversationId,
            runId,
            sequence: ++instructionSequenceRef.current,
            afterMessageIndex,
            content: prompt.trim(),
            attachments: attachments.map(toAttachmentRef),
            status: "queued",
          },
        ]);
      return true;
    },
    [flushOutputBuffers, isCurrentGeneratorRun],
  );

  const prepareUserInstructions = useCallback<UserInstructionSource["prepare"]>(
    async (backend, signal) => {
      const conversationId = runConversationIdRef.current;
      const runId = logicalRunIdRef.current;
      const epoch = generationRunEpochRef.current;
      const current = () =>
        !signal.aborted &&
        generatorRef.current === backend &&
        generationRunEpochRef.current === epoch &&
        logicalRunIdRef.current === runId &&
        isCurrentGeneratorRun(conversationId);
      if (!conversationId || !runId || !current()) return null;
      const store = useConversationStore.getState();
      const queued = (
        store.conversations[conversationId]?.pendingUserInstructions ?? []
      )
        .filter((item) => item.runId === runId && item.status === "queued")
        .sort((a, b) => a.sequence - b.sequence);
      if (!queued.length) return null;
      const instructions: PreparedUserInstruction[] = [];
      for (const item of queued) {
        try {
          const attachments = await resolveAttachmentsForModel(
            item.attachments,
          );
          if (!current()) return null;
          instructions.push({
            id: item.id,
            attachments,
            message: {
              role: "user",
              content: item.content,
              metadata: {
                instructionId: item.id,
                ...(item.attachments.length
                  ? { attachments: item.attachments }
                  : {}),
              },
            },
          });
        } catch {
          if (!current()) return null;
          store.setPendingUserInstructions(conversationId, (items) =>
            items.map((entry) =>
              entry.id === item.id && entry.status === "queued"
                ? { ...entry, status: "failed" }
                : entry,
            ),
          );
        }
      }
      if (!instructions.length || !current()) return null;
      const ids = new Set(instructions.map((item) => item.id));
      store.setPendingUserInstructions(conversationId, (items) =>
        items.map((item) =>
          ids.has(item.id) && item.status === "queued"
            ? { ...item, status: "delivering" }
            : item,
        ),
      );
      return {
        instructions,
        commit() {
          if (!current()) return false;
          flushOutputBuffers();
          return store.commitUserInstructions(
            conversationId,
            runId,
            [...ids],
            instructions.map((item) => item.message),
          );
        },
        fail(reason) {
          if (!current()) return;
          store.setPendingUserInstructions(conversationId, (items) =>
            items.map((item) =>
              ids.has(item.id) && item.status === "delivering"
                ? { ...item, status: reason }
                : item,
            ),
          );
        },
      } satisfies PreparedUserInstructionBatch;
    },
    [flushOutputBuffers, isCurrentGeneratorRun],
  );

  const run = useCallback(
    async (
      request: {
        prompt: string;
        attachments?: Attachment[];
      } | null,
    ) => {
      if (runConversationIdRef.current) return;
      const store = useConversationStore.getState();
      const conversationId = store.activeId;
      if (!conversationId) return;
      const original = store.conversations[conversationId];
      if (
        !original ||
        staticProjectError(original.files) ||
        !useSettingsStore.getState().isAIConfigured()
      )
        return;
      store.ensureWritableBranch(conversationId);
      const previous =
        useConversationStore.getState().conversations[conversationId];
      const identity = captureConversationIdentity(previous);
      const epoch = ++generationRunEpochRef.current;
      const isCurrentCandidate = () =>
        epoch === generationRunEpochRef.current &&
        isCurrentGeneratorRun(conversationId);
      runConversationIdRef.current = conversationId;
      runIdentityRef.current = identity;
      logicalRunIdRef.current = crypto.randomUUID();
      const report = (
        phase: GenerationActivity["phase"],
        usage?: GenerationUsage,
      ) =>
        setActivity((previous) =>
          previous?.conversationId === conversationId &&
          previous.phase === phase &&
          previous.usage === usage
            ? previous
            : { conversationId, phase, usage },
        );
      report("preparing");
      setRunState("preparing");
      setLastError(null);
      setLastUsage(undefined);
      setIsThinkingStreaming(false);
      setIsGenerating(true);

      const attachmentRefs = request?.attachments?.map(toAttachmentRef) ?? [];
      const currentRequest: Message | undefined = request
        ? {
            role: "user",
            content: request.prompt,
            ...(attachmentRefs.length
              ? { metadata: { attachments: attachmentRefs } }
              : {}),
          }
        : undefined;
      setMessages((messages) => {
        const normalized = cancelPendingToolCalls(
          removeErrorMessages(messages),
        );
        return currentRequest ? [...normalized, currentRequest] : normalized;
      });

      let candidate: WebAppGenerator | undefined;
      try {
        const config = await resolveEffectiveConfig();
        if (!isCurrentCandidate()) return;
        if (currentRequest && previous.title === DEFAULT_TITLE) {
          void triggerSmartTitle({
            conversationId,
            firstRequest:
              previous.messages.find(
                (message) =>
                  message.role === "user" && !message.metadata?.origin,
              ) ?? currentRequest,
            config,
          });
        }
        const [{ createOpenAIGenerator }, history, attachments] =
          await Promise.all([
            import("../lib/ai/client"),
            getMessagesForAPI(previous),
            request?.attachments?.length
              ? resolveAttachmentsForModel(request.attachments)
              : [],
          ]);
        if (!isCurrentCandidate()) return;
        const permissionSession = createHostProjectPermissionSession({
          conversationId,
          platform: "web",
          runtime: "api",
          bypassEnabled: false,
        });
        outputSchedulerRef.current?.clear();
        outputSchedulerRef.current = createAdaptiveOutputScheduler({
          isCurrent: isCurrentCandidate,
          append: (output) =>
            setMessages((previous) =>
              appendBufferedAssistantOutput(previous, output),
            ),
        });
        const generatorEvents: GeneratorEvents = {
          onText: (delta) => {
            if (!isCurrentCandidate()) return;
            report("responding");
            setRunState("streaming");
            setIsThinkingStreaming(false);
            flushThinkingBuffer();
            outputSchedulerRef.current?.push("text", delta);
          },
          onThinking: (delta) => {
            if (!isCurrentCandidate()) return;
            report("responding");
            setRunState("streaming");
            setIsThinkingStreaming(true);
            outputSchedulerRef.current?.push("thinking", delta);
          },
          onToolCall: (name, id) => {
            if (!isCurrentCandidate()) return;
            setIsThinkingStreaming(false);
            report(
              name === "list_files" ||
                name === "read_files" ||
                name === "search_in_files"
                ? "reading"
                : "writing",
            );
            setRunState("executingTool");
            flushOutputBuffers();

            const actualId =
              id || `call_${Math.random().toString(36).substring(2, 11)}`;
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              const newToolCall = {
                id: actualId,
                type: "function" as const,
                function: { name, arguments: "" },
              };
              if (last?.role === "assistant") {
                if (last.tool_calls?.some((tc) => tc.id === actualId))
                  return prev;
                return [
                  ...prev.slice(0, -1),
                  {
                    ...last,
                    tool_calls: [...(last.tool_calls || []), newToolCall],
                  },
                ];
              }
              return [
                ...prev,
                {
                  role: "assistant" as const,
                  content: null,
                  tool_calls: [newToolCall],
                },
              ];
            });
          },
          onToolResult: (_name, _args, result, _toolCallId, output) => {
            if (!isCurrentCandidate()) return;
            const persistedArguments = serializeToolArgumentsForHistory(
              _name,
              _args,
            );
            const persistedResult = sanitizeToolResultForHistory(
              _name,
              _args,
              result,
            );
            const persistedOutput = sanitizeToolExecutionOutputForHistory(
              _name,
              _args,
              output,
            );
            setMessages((prev) => {
              const msgs = [...prev];
              const target = findPendingToolCall(msgs, _toolCallId);
              if (target) {
                const { messageIndex, toolCallIndex } = target;
                const toolCall = msgs[messageIndex].tool_calls![toolCallIndex];
                const updatedToolCalls = [...msgs[messageIndex].tool_calls!];
                updatedToolCalls[toolCallIndex] = {
                  ...toolCall,
                  function: {
                    ...toolCall.function,
                    arguments: persistedArguments,
                  },
                };
                msgs[messageIndex] = {
                  ...msgs[messageIndex],
                  tool_calls: updatedToolCalls,
                };
                return [
                  ...msgs,
                  {
                    role: "tool",
                    content: persistedResult,
                    tool_call_id: toolCall.id,
                    ...(persistedOutput ? { toolOutput: persistedOutput } : {}),
                  },
                ];
              }
              console.warn(
                "Couldn't find matching tool call for result:",
                _name,
              );
              return prev;
            });
          },
          onFileChange: (newFiles) => {
            if (!isCurrentCandidate()) return;
            setFiles(newFiles);
          },
          onRepair: () => {
            if (isCurrentCandidate()) report("repairing");
          },
          onComplete: (result) => {
            if (!isCurrentCandidate()) return;
            setLastUsage(result.usage);
            const incomplete =
              result.aborted ||
              result.maxIterationsReached ||
              (result.termination !== undefined &&
                result.termination !== "model_finished");
            const pending =
              useConversationStore.getState().conversations[conversationId]
                ?.pendingUserInstructions ?? [];
            if (
              !incomplete &&
              pending.some(
                (item) =>
                  item.runId === logicalRunIdRef.current &&
                  (item.status === "queued" || item.status === "delivering"),
              )
            ) {
              report("preparing");
              flushOutputBuffers();
              setRunState("preparing");
              return;
            }
            const state = useConversationStore.getState();
            const project = state.conversations[conversationId];
            if (!incomplete && project?.titleState === "pending") {
              const title = projectTitleFromHTML(
                project.files["index.html"] ?? "",
              );
              state.renameConversation(conversationId, title ?? project.title);
            }
            setIsThinkingStreaming(false);
            report(
              result.aborted ? "stopped" : incomplete ? "partial" : "completed",
              result.usage,
            );
            setRunState(incomplete ? "idle" : "completed");
            flushOutputBuffers();
            if (incomplete && !result.aborted) {
              const reason = result.termination;
              setMessages((prev) => [
                ...prev,
                {
                  role: "assistant",
                  content:
                    reason && Object.hasOwn(generationStopMessages, reason)
                      ? getT().generation.stops[
                          reason as keyof typeof generationStopMessages
                        ]
                      : getT().message.toolBudgetReached,
                  isError: true,
                },
              ]);
            }
            createSnapshotForCurrentState();
          },
          onError: (error) => {
            if (!isCurrentCandidate()) return;
            setLastUsage(candidate?.getLastUsage?.());
            flushOutputBuffers();
            setIsThinkingStreaming(false);
            setLastError(classifyGenerationError(error));
            report("failed", candidate?.getLastUsage?.());
            setRunState("error");
            console.error("Generation error:", error);
          },
          onRetry: (attempt, maxAttempts, error) => {
            if (!isCurrentCandidate()) return;
            setIsThinkingStreaming(false);
            report("retrying");
            clearOutputBuffers();
            console.warn(
              `Retrying API request (${attempt}/${maxAttempts}):`,
              error.message,
            );
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last?.role === "assistant") {
                return prev.slice(0, -1);
              }
              return prev;
            });
          },
        };

        const verificationViewer = crypto.randomUUID();
        candidate = createOpenAIGenerator(
          config,
          generatorEvents,
          previous.files,
          {
            conversationId,
            userInstructions: { prepare: prepareUserInstructions },
            verifyFiles: async (newFiles, signal) => {
              if (!isCurrentCandidate()) return null;
              report("checking");
              try {
                const { findings } = await publishStaticSnapshot(
                  newFiles,
                  previous.assets ?? {},
                  verificationViewer,
                  signal,
                  true,
                );
                return isCurrentCandidate() && !signal.aborted
                  ? (findings ?? null)
                  : null;
              } catch {
                return null;
              }
            },
            authorizeToolCall: () =>
              isCurrentCandidate()
                ? undefined
                : "The generation run is no longer current.",
            projectPermissionSession: permissionSession,
            onProjectPermissionAuthorityChange: () =>
              publishProjectPermissionAuthority(
                conversationId,
                permissionSession,
              ),
            onProjectPermissionRequestFinished: (id, error) =>
              useProjectPermissionStore.getState().finishRequest(id, error),
          },
        );
        generatorRef.current = candidate;
        registerProjectPermissionSession(
          conversationId,
          permissionSession,
          () => candidate?.rotateProjectPermissionAuthority(),
        );
        candidate.setSystemPromptSuffix(
          buildCustomSystemPromptSection(
            useSettingsStore.getState().system.customSystemPrompt,
          ),
        );
        candidate.syncMessages(history);
        let result = request
          ? await candidate.generate(request.prompt, attachments)
          : await candidate.retry();
        // An update can arrive between the final model turn and completion.
        const pendingUpdates = () =>
          (
            useConversationStore.getState().conversations[conversationId]
              ?.pendingUserInstructions ?? []
          ).filter(
            (item) =>
              item.runId === logicalRunIdRef.current &&
              item.status === "queued",
          );
        while (
          isCurrentCandidate() &&
          !result.aborted &&
          !result.maxIterationsReached &&
          (!result.termination || result.termination === "model_finished")
        ) {
          const queued = pendingUpdates();
          if (!queued.length) break;
          result = await candidate.generate(
            "Continue the current task with the queued user updates. Preserve completed work.",
            undefined,
            true,
          );
          const remaining = new Set(pendingUpdates().map(({ id }) => id));
          if (queued.some(({ id }) => remaining.has(id))) break;
        }
      } catch (error) {
        if (
          isCurrentCandidate() &&
          !(error instanceof Error && error.name === "AbortError")
        ) {
          appendGenerationError(error, { replaceExisting: true });
        }
      } finally {
        if (isCurrentCandidate()) {
          candidate?.abort();
          generatorRef.current = null;
          runConversationIdRef.current = null;
          useConversationStore
            .getState()
            .cancelUserInstructions(conversationId);
          setIsGenerating(false);
          setIsThinkingStreaming(false);
          setRunState((state) =>
            state === "error" || state === "aborted" ? state : "idle",
          );
        }
      }
    },
    [
      appendGenerationError,
      clearOutputBuffers,
      flushOutputBuffers,
      flushThinkingBuffer,
      isCurrentGeneratorRun,
      prepareUserInstructions,
      resolveEffectiveConfig,
      setFiles,
      setIsGenerating,
      setMessages,
      triggerSmartTitle,
    ],
  );

  const generate = useCallback(
    (prompt: string, attachments?: Attachment[]) =>
      run({ prompt, attachments }),
    [run],
  );
  const retry = useCallback(() => run(null), [run]);
  const continueTask = useCallback(
    () => generate("Continue the current task. Preserve completed work."),
    [generate],
  );

  const stop = useCallback(() => {
    flushOutputBuffers();
    const conversationId = runConversationIdRef.current;
    const usage = generatorRef.current?.getLastUsage?.();
    invalidateGenerator("user-stopped");
    if (conversationId)
      setActivity({ conversationId, phase: "stopped", usage });
    setLastUsage(usage);
    setRunState("aborted");
    createSnapshotForCurrentState();
  }, [flushOutputBuffers, invalidateGenerator]);

  const withdrawLastUserMessage = useCallback((): WithdrawnUserDraft | null => {
    const state = useConversationStore.getState();
    const conversationId = state.activeId;
    const conversation = conversationId
      ? state.conversations[conversationId]
      : undefined;
    const withdrawableIndex = conversation
      ? findWithdrawableUserMessageIndex(conversation.messages)
      : null;
    const lastMessage =
      withdrawableIndex === null
        ? undefined
        : conversation?.messages[withdrawableIndex];
    if (
      !conversationId ||
      !conversation ||
      lastMessage?.role !== "user" ||
      lastMessage.metadata?.origin
    ) {
      return null;
    }

    invalidateGenerator();
    const removed = useConversationStore
      .getState()
      .withdrawLastUserMessage(conversationId);
    if (!removed) return null;
    const draft: WithdrawnUserDraft = {
      content: userMessageTextForDraft(removed),
      attachments: (removed.metadata?.attachments ?? []).map((attachment) => ({
        ...attachment,
      })),
    };
    const retained =
      useConversationStore.getState().conversations[conversationId];
    if (
      retained?.titleState === "pending" &&
      !retained.messages.some(
        (message) => message.role === "user" && !message.metadata?.origin,
      )
    ) {
      useConversationStore
        .getState()
        .renameConversation(conversationId, DEFAULT_TITLE);
    }
    setLastError(null);
    setIsThinkingStreaming(false);
    setRunState("idle");
    setIsGenerating(false);
    return draft;
  }, [invalidateGenerator, setIsGenerating]);

  return {
    generate,
    enqueueInstruction,
    stop,
    withdrawLastUserMessage,
    retry,
    continueTask,
    updateFiles,
    deleteFile,
    renameFile,
    moveFile,
    compressContext,
    invalidateGenerator,
    activity,
    runState,
    lastError,
    lastUsage,
    isThinkingStreaming,
  };
}
