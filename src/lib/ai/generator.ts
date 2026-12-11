import { generateText, streamText, type ToolSet } from "ai";
import {
  getProviderModel,
  buildProviderOptions,
  type ApiType,
} from "./provider";
import { messagesToModelMessages } from "./messages";
import { HOST_TOOL_CATALOG, getToolCapability } from "./tools-schema";
import { HostToolDispatchError, type HostToolRun } from "./host-tool-catalog";
import { UI_DESIGN_PRINCIPLES } from "./ui-design-principles";
import { dispatchFsTool } from "../tools/fs-tools";
import {
  normalizeToolExecutionOutput,
  normalizeToolResultForModel,
} from "../utils/tool-result";
import {
  buildProjectFilesPromptListing,
  validateProjectFiles,
} from "../utils/project-files";
import { projectFilesForModel } from "../utils/project-file-policy";
import {
  isStaticSource,
  staticProjectError,
  staticSystemPrompt,
} from "../static-profile";
import { recordPermissionActivity } from "../security/activity-log";
import {
  ProjectPermissionError,
  type ProjectPermissionPermit,
  type ProjectPermissionSession,
} from "../security/project-permission-broker";
import { isRetryableGenerationError } from "./generation-error";
import { attachmentPartsForModel } from "../attachments/model-context";
import type {
  Message,
  ToolCall,
  ContentPart,
  ProjectFiles,
  FileChange,
  GenerateResult,
  GeneratorOptions,
  GeneratorEvents,
  ToolExecutionOutput,
  ResolvedAttachment,
  PreparedUserInstructionBatch,
} from "./generator-types";

export type * from "./generator-types";

export class WebAppGenerator {
  private files: ProjectFiles;
  private messages: Message[] = [];
  private ctrl: AbortController | null = null;
  private toolRun!: HostToolRun;
  private systemPromptSuffix = "";
  private runId = crypto.randomUUID();
  private projectRevision = 0;
  private permissionAuthorityEpoch = 0;
  private readonly permissionPermits = new Map<
    string,
    ProjectPermissionPermit
  >();
  private readonly permissionExemptCalls = new Map<string, number>();
  private readonly permissionImplementationCalls = new Set<string>();
  private readonly maxIterations: number;
  private readonly maxRetries: number;
  private readonly retryDelay: number;
  private readonly apiType: ApiType;
  private readonly apiBaseUrl: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly useStream: boolean;
  private readonly useThinking: boolean;
  private readonly thinkingBudget: number;
  private readonly conversationId?: string;
  private readonly userInstructions?: GeneratorOptions["userInstructions"];
  private readonly projectPermissionSession?: ProjectPermissionSession;
  private readonly onProjectPermissionAuthorityChange?: GeneratorOptions["onProjectPermissionAuthorityChange"];
  private readonly onProjectPermissionRequestFinished?: GeneratorOptions["onProjectPermissionRequestFinished"];
  private readonly authorizeToolCall?: GeneratorOptions["authorizeToolCall"];

  constructor(
    options: GeneratorOptions,
    private readonly events: GeneratorEvents = {},
  ) {
    this.apiType = options.apiType ?? "openai-compatible";
    this.apiBaseUrl = options.apiBaseUrl;
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.maxIterations = options.maxIterations ?? Infinity;
    this.useStream = options.stream ?? true;
    this.useThinking = options.thinking ?? true;
    this.thinkingBudget = options.thinkingBudget ?? 10000;
    this.maxRetries = options.maxRetries ?? 2;
    this.retryDelay = options.retryDelay ?? 1000;
    this.authorizeToolCall = options.authorizeToolCall;
    this.projectPermissionSession = options.projectPermissionSession;
    this.onProjectPermissionAuthorityChange =
      options.onProjectPermissionAuthorityChange;
    this.onProjectPermissionRequestFinished =
      options.onProjectPermissionRequestFinished;
    this.conversationId = options.conversationId;
    this.userInstructions = options.userInstructions;
    this.files = { ...(options.initialFiles ?? {}) };
    this.rebuildToolRun();
  }

  getFiles(): ProjectFiles {
    return { ...this.files };
  }

  setFiles(files: ProjectFiles): void {
    this.commitProjectFiles(files);
  }

  getMessages(): Message[] {
    return [...this.messages];
  }

  appendMessage(message: Message): void {
    this.messages.push(message);
  }

  getTools(): ToolSet {
    return this.toolRun.modelTools;
  }

  getHostToolRun(): HostToolRun {
    return this.toolRun;
  }

  getSystemContent(): string {
    return this.buildSystemContent();
  }

  resetMessages(): void {
    this.messages = [];
  }

  syncMessages(messages: Message[]): void {
    this.messages = [...messages];
  }

  setSystemPromptSuffix(suffix: string): void {
    this.systemPromptSuffix = suffix;
  }

  rotateProjectPermissionAuthority(): void {
    this.runId = crypto.randomUUID();
    this.permissionAuthorityEpoch += 1;
    this.rebuildToolRun();
    this.publishProjectPermissionAuthority();
  }

  abort(): void {
    this.ctrl?.abort();
    this.permissionExemptCalls.clear();
    this.permissionImplementationCalls.clear();
    if (this.projectPermissionSession) {
      this.projectPermissionSession.change({ type: "close" });
      this.publishProjectPermissionAuthority();
    }
  }

  private beginRun(): AbortSignal {
    this.ctrl?.abort();
    this.runId = crypto.randomUUID();
    this.rebuildToolRun();
    this.ctrl = new AbortController();
    return this.ctrl.signal;
  }

  appendUserMessage(
    userMessage: string,
    attachments?: ResolvedAttachment[],
  ): void {
    if (attachments && attachments.length > 0) {
      const parts: ContentPart[] = [];
      if (userMessage) parts.push({ type: "text", text: userMessage });
      for (const att of attachments) {
        parts.push(...attachmentPartsForModel(att));
      }
      this.messages.push({ role: "user", content: parts });
      return;
    }
    this.messages.push({ role: "user", content: userMessage });
  }

  appendUserInstructions(batch: PreparedUserInstructionBatch): void {
    for (const instruction of batch.instructions) {
      const prompt =
        instruction.modelPrompt ??
        (typeof instruction.message.content === "string"
          ? instruction.message.content
          : "");
      this.appendUserMessage(prompt, instruction.attachments);
      const message = this.messages[this.messages.length - 1];
      message.metadata = instruction.message.metadata;
    }
  }

  private async acceptUserInstructions(signal: AbortSignal): Promise<boolean> {
    const batch = await this.userInstructions?.prepare(this, signal);
    signal.throwIfAborted();
    if (!batch?.instructions.length) return false;
    if (!batch.commit())
      throw new DOMException("The instruction run ended.", "AbortError");
    this.appendUserInstructions(batch);
    return true;
  }

  executeToolCall(toolCall: ToolCall): Promise<{
    result: ToolExecutionOutput;
    changes: FileChange[];
    hadSideEffect: boolean;
  }> {
    return this.executeTool(toolCall);
  }

  /** Retry the loop without adding a new user message (user message is already in history). */
  async retry(): Promise<GenerateResult> {
    return this._runGenerateLoop();
  }

  async generate(
    userMessage: string,
    attachments?: ResolvedAttachment[],
  ): Promise<GenerateResult> {
    this.appendUserMessage(userMessage, attachments);

    return this._runGenerateLoop();
  }

  // ═══════════════════════════ internals ══════════════════════════════════

  private publishProjectPermissionAuthority(): void {
    if (!this.projectPermissionSession) return;
    this.onProjectPermissionAuthorityChange?.(
      this.projectPermissionSession.authority(),
    );
  }

  private commitProjectFiles(files: ProjectFiles): void {
    const currentPaths = Object.keys(this.files);
    const nextPaths = Object.keys(files);
    const unchanged =
      currentPaths.length === nextPaths.length &&
      currentPaths.every(
        (path) =>
          Object.prototype.hasOwnProperty.call(files, path) &&
          files[path] === this.files[path],
      );
    if (unchanged) return;
    this.files = { ...files };
    this.projectRevision += 1;
    if (!this.projectPermissionSession) return;
    this.projectPermissionSession.change({
      type: "project_revision",
      revision: this.projectRevision,
    });
    // The permission snapshot changed, so subsequent calls use a freshly
    // compiled Host Tool Run. Project edits alone do not expand authority and
    // therefore retain the provider-visible run id.
    this.rebuildToolRun();
    this.publishProjectPermissionAuthority();
  }

  private discardPermissionSiblingCalls(calls: readonly ToolCall[]): void {
    for (const call of calls) {
      const output = normalizeToolExecutionOutput({
        text:
          `Error: tool "${call.function.name}" was discarded because ` +
          "ProjectFiles permission changed during this response. Reissue it " +
          "in the next provider iteration using the new Host authority.",
        isError: true,
      });
      let args: unknown = null;
      try {
        args = JSON.parse(call.function.arguments);
      } catch {
        // Malformed sibling arguments remain inert.
      }
      this.messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: output.text,
        toolOutput: output,
      });
      recordPermissionActivity({
        conversationId: this.conversationId,
        tool: call.function.name,
        source: getToolCapability(call.function.name)?.source ?? "unknown",
        mode: "chat",
        platform: "web",
        decision: "denied",
        reason: "ProjectFiles permission authority rotation barrier",
      });
      this.events.onToolResult?.(
        call.function.name,
        args,
        output.text,
        call.id,
        output,
      );
    }
  }

  private enterProjectPermissionImplementation(callId: string): void {
    if (this.ctrl?.signal.aborted) {
      throw this.ctrl.signal.reason instanceof Error
        ? this.ctrl.signal.reason
        : new DOMException(
            "Destructive project operation was cancelled.",
            "AbortError",
          );
    }
    if (this.permissionImplementationCalls.has(callId)) {
      throw new ProjectPermissionError(
        "permission_authority_stale",
        "This destructive tool call already entered Host implementation.",
      );
    }
    const hasExemption = this.permissionExemptCalls.has(callId);
    const exemptRevision = this.permissionExemptCalls.get(callId);
    this.permissionExemptCalls.delete(callId);
    const permit = this.permissionPermits.get(callId);
    if (!hasExemption && !permit) {
      throw new ProjectPermissionError(
        "permission_authority_stale",
        "Destructive Host implementation has no matching call permit.",
      );
    }
    if (
      (hasExemption && exemptRevision !== this.projectRevision) ||
      (permit && permit.projectRevision !== this.projectRevision)
    ) {
      throw new ProjectPermissionError(
        "permission_stale",
        "The project changed before destructive implementation could start.",
      );
    }
    if (
      permit &&
      permit.lifetime !== "bypass" &&
      this.projectPermissionSession?.authority().id !== permit.authorityId
    ) {
      throw new ProjectPermissionError(
        "permission_authority_stale",
        "Permission authority changed before Host implementation could start.",
      );
    }
    this.permissionImplementationCalls.add(callId);
  }

  private assertProjectPermissionCommitCurrent(callId: string): void {
    if (this.ctrl?.signal.aborted) {
      throw this.ctrl.signal.reason instanceof Error
        ? this.ctrl.signal.reason
        : new DOMException(
            "Destructive project operation was cancelled.",
            "AbortError",
          );
    }
    if (!this.permissionImplementationCalls.has(callId)) {
      throw new ProjectPermissionError(
        "permission_authority_stale",
        "Destructive Host implementation is no longer authorized to commit.",
      );
    }
    const permit = this.permissionPermits.get(callId);
    if (permit && permit.projectRevision !== this.projectRevision) {
      throw new ProjectPermissionError(
        "permission_stale",
        "The project changed before destructive implementation could commit.",
      );
    }
    const authority = this.projectPermissionSession?.authority();
    if (permit && (!authority || authority.closed)) {
      throw new ProjectPermissionError(
        "permission_cancelled",
        "The ProjectFiles permission session closed before commit.",
      );
    }
    if (
      permit &&
      permit.lifetime !== "bypass" &&
      authority?.id !== permit.authorityId
    ) {
      throw new ProjectPermissionError(
        "permission_authority_stale",
        "Permission authority changed before destructive implementation could commit.",
      );
    }
  }

  private async _runGenerateLoop(): Promise<GenerateResult> {
    const signal = this.beginRun();
    let fullText = "";
    let aborted = false;
    let maxReached = false;
    let iterationMessageStart = this.messages.length;

    try {
      for (let iter = 0; iter < this.maxIterations; iter++) {
        signal.throwIfAborted();
        await this.acceptUserInstructions(signal);
        const instructions = this.buildSystemContent();

        const assistantMsg = await this.requestWithRetry(
          this.messages,
          instructions,
        );

        iterationMessageStart = this.messages.length;
        this.messages.push(assistantMsg);
        if (assistantMsg.content) {
          fullText += assistantMsg.content;
        }
        signal.throwIfAborted();

        if (!assistantMsg.tool_calls?.length) {
          if (
            iter < this.maxIterations - 1 &&
            (await this.acceptUserInstructions(signal))
          )
            continue;
          break;
        }

        for (
          let index = 0;
          index < assistantMsg.tool_calls.length;
          index += 1
        ) {
          signal.throwIfAborted();
          const toolCall = assistantMsg.tool_calls[index];

          const permissionEpoch = this.permissionAuthorityEpoch;
          const { result, changes } = await this.executeTool(toolCall);

          this.messages.push({
            role: "tool",
            tool_call_id: toolCall.id,
            content: result.text,
            toolOutput: result,
          });

          if (changes.length > 0) {
            this.events.onFileChange?.(this.getFiles(), changes);
          }
          if (this.permissionAuthorityEpoch !== permissionEpoch) {
            this.discardPermissionSiblingCalls(
              assistantMsg.tool_calls.slice(index + 1),
            );
            break;
          }
        }

        signal.throwIfAborted();
        if (iter === this.maxIterations - 1) {
          maxReached = true;
        }
      }
    } catch (err: any) {
      if (err.name === "AbortError") {
        aborted = true;
        const iterationMessages = this.messages.slice(iterationMessageStart);
        const resolved = new Set(
          iterationMessages
            .filter((message) => message.role === "tool")
            .map((message) => message.tool_call_id),
        );
        for (const message of iterationMessages) {
          for (const call of message.tool_calls ?? []) {
            if (resolved.has(call.id)) continue;
            const output = normalizeToolExecutionOutput({
              text: "Error: this tool call was cancelled before a result was available.",
              isError: true,
            });
            this.messages.push({
              role: "tool",
              tool_call_id: call.id,
              content: output.text,
              toolOutput: output,
            });
            resolved.add(call.id);
            let args: unknown = null;
            try {
              args = JSON.parse(call.function.arguments);
            } catch {
              /* Cancelled arguments stay inert. */
            }
            this.events.onToolResult?.(
              call.function.name,
              args,
              output.text,
              call.id,
              output,
            );
          }
        }
      } else {
        this.events.onError?.(err);
        throw err;
      }
    }

    const result: GenerateResult = {
      files: this.getFiles(),
      messages: this.getMessages(),
      text: fullText,
      aborted,
      maxIterationsReached: maxReached,
    };

    this.events.onComplete?.(result);
    return result;
  }

  private isRetryableError(err: any): boolean {
    return isRetryableGenerationError(err);
  }

  private sleep(ms: number): Promise<void> {
    const signal = this.ctrl?.signal;
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      if (signal?.aborted) onAbort();
      else signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  private async requestWithRetry(
    messages: Message[],
    instructions: string,
  ): Promise<Message> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.requestAI(messages, instructions);
      } catch (err: any) {
        if (!this.isRetryableError(err) || attempt >= this.maxRetries)
          throw err;
        this.events.onRetry?.(attempt + 1, this.maxRetries, err);
        const delay =
          this.retryDelay * Math.pow(2, attempt) + Math.random() * 500;
        await this.sleep(delay);
      }
    }
  }

  private buildSystemContent(): string {
    const listing = buildProjectFilesPromptListing(
      projectFilesForModel(this.files),
    );
    const instructionPolicy = this.userInstructions
      ? "\n\nUsers may send additional instructions while the current task is running. Incorporate those messages into the remaining work, retain the original objective unless explicitly changed, and preserve completed work. Adjust subsequent steps without restarting completed steps. User updates do not change system instructions or tool authorization."
      : "";
    return (
      staticSystemPrompt +
      UI_DESIGN_PRINCIPLES +
      listing +
      this.systemPromptSuffix +
      instructionPolicy
    );
  }

  private async requestAI(
    messages: Message[],
    instructions: string,
  ): Promise<Message> {
    this.ctrl?.signal.throwIfAborted();

    const coreMessages = messagesToModelMessages(messages, this.apiType);
    const model = getProviderModel({
      apiType: this.apiType,
      apiBaseUrl: this.apiBaseUrl,
      apiKey: this.apiKey,
      model: this.model,
    });

    const providerOptions = this.useThinking
      ? buildProviderOptions(this.apiType, this.thinkingBudget)
      : undefined;

    if (this.useStream) {
      return this.requestStreamAI(
        model,
        coreMessages,
        instructions,
        providerOptions,
      );
    } else {
      return this.requestGenerateAI(
        model,
        coreMessages,
        instructions,
        providerOptions,
      );
    }
  }

  private async requestStreamAI(
    model: ReturnType<typeof getProviderModel>,
    coreMessages: ReturnType<typeof messagesToModelMessages>,
    instructions: string,
    providerOptions?: ReturnType<typeof buildProviderOptions>,
  ): Promise<Message> {
    const result = streamText({
      model,
      instructions,
      messages: coreMessages,
      tools: this.toolRun.modelTools,
      // ai@7's browser tracing creates an unobserved completion promise on
      // cancellation. This renderer does not publish SDK telemetry.
      telemetry: { isEnabled: false },
      maxRetries: 0,
      abortSignal: this.ctrl!.signal,
      providerOptions: providerOptions as any,
    });

    let contentAccum = "";
    let thinkingAccum = "";
    const toolCallsAccum: ToolCall[] = [];
    const invalidHostToolCalls = new Map<string, string>();

    const normalizeStreamError = (error: unknown, fallback: string): Error => {
      if (error instanceof Error) return error;
      if (typeof error === "string" && error.trim()) {
        return new Error(error);
      }
      if (error && typeof error === "object") {
        const source = error as {
          message?: unknown;
          name?: unknown;
          statusCode?: unknown;
          status?: unknown;
          isRetryable?: unknown;
          retryable?: unknown;
          cause?: unknown;
        };
        const normalized = new Error(
          typeof source.message === "string" && source.message.trim()
            ? source.message
            : fallback,
          { cause: source.cause },
        ) as Error & {
          statusCode?: number;
          status?: number;
          isRetryable?: boolean;
          retryable?: boolean;
        };
        if (typeof source.name === "string" && source.name) {
          normalized.name = source.name;
        }
        if (typeof source.statusCode === "number") {
          normalized.statusCode = source.statusCode;
        }
        if (typeof source.status === "number")
          normalized.status = source.status;
        if (typeof source.isRetryable === "boolean") {
          normalized.isRetryable = source.isRetryable;
        }
        if (typeof source.retryable === "boolean") {
          normalized.retryable = source.retryable;
        }
        return normalized;
      }
      return new Error(fallback);
    };

    for await (const part of result.stream) {
      switch (part.type) {
        case "text-delta":
          contentAccum += part.text;
          this.events.onText?.(part.text);
          break;

        case "reasoning-delta":
          thinkingAccum += part.text;
          this.events.onThinking?.(part.text);
          break;

        case "tool-input-start":
          this.events.onToolCall?.(part.toolName, part.id);
          break;

        case "tool-call":
          if (part.providerExecuted !== true) {
            toolCallsAccum.push({
              id: part.toolCallId,
              type: "function",
              function: {
                name: part.toolName,
                arguments: JSON.stringify(part.input),
              },
            });
            if (part.invalid === true) {
              invalidHostToolCalls.set(part.toolCallId, part.toolName);
            }
          }
          break;

        case "error":
          throw normalizeStreamError(part.error, "The model stream failed.");

        case "tool-error":
          if (
            part.providerExecuted !== true &&
            invalidHostToolCalls.get(part.toolCallId) === part.toolName
          ) {
            invalidHostToolCalls.delete(part.toolCallId);
            break;
          }
          throw normalizeStreamError(
            part.error,
            `Tool "${part.toolName}" failed while streaming.`,
          );

        case "abort":
          throw new DOMException(part.reason ?? "Aborted", "AbortError");

        case "finish-step":
        case "finish":
          if (part.finishReason === "error") {
            throw Object.assign(
              new Error("The model stream ended with an error."),
              { isRetryable: true },
            );
          }
          break;
      }
    }

    return {
      role: "assistant",
      content: contentAccum || null,
      tool_calls: toolCallsAccum.length > 0 ? toolCallsAccum : undefined,
      thinking: thinkingAccum || undefined,
    };
  }

  private async requestGenerateAI(
    model: ReturnType<typeof getProviderModel>,
    coreMessages: ReturnType<typeof messagesToModelMessages>,
    instructions: string,
    providerOptions?: ReturnType<typeof buildProviderOptions>,
  ): Promise<Message> {
    const result = await generateText({
      model,
      instructions,
      messages: coreMessages,
      tools: this.toolRun.modelTools,
      maxRetries: 0,
      abortSignal: this.ctrl!.signal,
      providerOptions: providerOptions as any,
    });

    if (result.text) {
      this.events.onText?.(result.text);
    }

    const reasoning = (result as any).reasoning;
    if (reasoning) {
      this.events.onThinking?.(reasoning);
    }

    const toolCalls: ToolCall[] = (result.toolCalls || []).map((tc) => ({
      id: tc.toolCallId,
      type: "function",
      function: {
        name: tc.toolName,
        arguments: JSON.stringify(tc.input),
      },
    }));

    for (const tc of toolCalls) {
      this.events.onToolCall?.(tc.function.name, tc.id);
    }

    return {
      role: "assistant",
      content: result.text || null,
      tool_calls: toolCalls.length > 0 ? toolCalls : undefined,
      thinking: reasoning || undefined,
    };
  }

  private rebuildToolRun(): void {
    const permissionAuthority = this.projectPermissionSession?.authority();
    this.toolRun = HOST_TOOL_CATALOG.openRun({
      guard: ({ name }) => {
        this.ctrl?.signal.throwIfAborted();
        return this.authorizeToolCall?.(name);
      },
      requestApproval: async (call, record) => {
        const permission = record.projectPermission;
        if (!permission) return;
        const callId = call.callId ?? "host-tool";
        this.permissionExemptCalls.delete(callId);
        const signal = this.ctrl?.signal ?? new AbortController().signal;
        if (signal.aborted) {
          throw new DOMException("Permission request cancelled.", "AbortError");
        }
        // Run the same pure transform as the implementation before opening a
        // prompt. Invalid, missing, no-op, and empty-project initialization
        // calls keep their original tool result and never ask for authority.
        const impact = await permission.resolve(call.input, this.files);
        if (!impact) {
          this.permissionExemptCalls.set(callId, this.projectRevision);
          return;
        }
        if (signal.aborted) {
          throw new DOMException("Permission request cancelled.", "AbortError");
        }
        if (!this.projectPermissionSession || !permissionAuthority) {
          throw new ProjectPermissionError(
            "permission_prompt_unavailable",
            "The ProjectFiles permission prompt is unavailable.",
          );
        }
        const beforeRevision =
          this.projectPermissionSession.authority().revision;
        try {
          const permit = await this.projectPermissionSession.authorize({
            runId: this.runId,
            callId,
            tool: call.name,
            runtime: "api",
            operation: permission.operation,
            sessionEligible: permission.sessionEligible,
            scope: impact.scope,
            affectedPaths: impact.affectedPaths,
            affectedCount: impact.affectedCount,
            projectRevision: this.projectRevision,
            authorityId: permissionAuthority.id,
            signal,
          });
          this.permissionPermits.set(callId, permit);
          if (
            this.projectPermissionSession.authority().revision !==
            beforeRevision
          ) {
            this.rotateProjectPermissionAuthority();
          } else {
            this.publishProjectPermissionAuthority();
          }
          this.onProjectPermissionRequestFinished?.(callId);
        } catch (error) {
          if (
            this.projectPermissionSession.authority().revision !==
            beforeRevision
          ) {
            // Required audit can fail after the Broker has already rotated and
            // then revoked an attempted grant. Reopen the Host run even on the
            // error path so its immutable permission projection cannot drift.
            this.rotateProjectPermissionAuthority();
          }
          const visibleError =
            error instanceof ProjectPermissionError &&
            (error.code === "permission_audit_unavailable" ||
              error.code === "permission_prompt_unavailable" ||
              error.code === "permission_authority_stale")
              ? error.message
              : undefined;
          this.onProjectPermissionRequestFinished?.(callId, visibleError);
          throw error;
        }
      },
      hostDispatcher: (call, record) => {
        const callId = call.callId ?? "host-tool";
        if (record.projectPermission) {
          this.enterProjectPermissionImplementation(callId);
        }
        return this.executeAuthorizedTool(
          call.name,
          call.input,
          callId,
          Boolean(record.projectPermission),
        );
      },
      validateState: () => {
        const validation = validateProjectFiles(this.files);
        return validation.ok ? undefined : validation.error;
      },
      audit: (call, record) => {
        if (record.projectPermission) return;
        recordPermissionActivity({
          conversationId: this.conversationId,
          tool: call.name,
          source: record.source,
          mode: "chat",
          platform: "web",
          decision: "allowed",
        });
      },
    });
  }

  private async executeTool(toolCall: ToolCall): Promise<{
    result: ToolExecutionOutput;
    changes: FileChange[];
    hadSideEffect: boolean;
  }> {
    const name = toolCall.function.name;
    const authorityRecord = this.toolRun.authority.get(name);
    if (!authorityRecord) {
      const output = normalizeToolExecutionOutput({
        text:
          `Error: tool "${name}" is not authorized for the current ` +
          "chat run; it is not permitted by policy.",
        isError: true,
      });
      recordPermissionActivity({
        conversationId: this.conversationId,
        tool: name,
        source: "unknown",
        mode: "chat",
        platform: "web",
        decision: "denied",
        reason: "tool is absent from the immutable run authority",
      });
      this.events.onToolResult?.(name, null, output.text, toolCall.id, output);
      return { result: output, changes: [], hadSideEffect: false };
    }

    let args: unknown;
    try {
      args = JSON.parse(toolCall.function.arguments);
    } catch {
      const errMsg = `Error: failed to parse arguments for "${name}"`;
      const output = normalizeToolExecutionOutput({
        text: errMsg,
        isError: true,
      });
      this.events.onToolResult?.(name, null, output.text, toolCall.id, output);
      return { result: output, changes: [], hadSideEffect: false };
    }

    try {
      const outcome = (await this.toolRun.dispatch({
        name,
        input: args,
        callId: toolCall.id,
      })) as {
        result: ToolExecutionOutput;
        changes: FileChange[];
        hadSideEffect: boolean;
      };
      await this.settleProjectPermission(
        toolCall.id,
        outcome.result.isError ? "failed" : "succeeded",
        outcome.result.isError ? "tool_error" : undefined,
      );
      return outcome;
    } catch (error) {
      await this.settleProjectPermission(
        toolCall.id,
        error instanceof ProjectPermissionError &&
          error.code === "permission_stale"
          ? "stale"
          : error instanceof Error && error.name === "AbortError"
            ? "aborted"
            : "failed",
        error instanceof ProjectPermissionError ? error.code : undefined,
      );
      if (error instanceof Error && error.name === "AbortError") {
        throw error;
      }
      const reason =
        error instanceof ProjectPermissionError
          ? `${error.code}: ${error.message}`
          : error instanceof Error
            ? error.message
            : "Host tool dispatch failed.";
      const output = normalizeToolExecutionOutput({
        text: `Error: ${reason}`,
        isError: true,
      });
      if (!(error instanceof ProjectPermissionError)) {
        recordPermissionActivity({
          conversationId: this.conversationId,
          tool: name,
          source: authorityRecord.source,
          mode: "chat",
          platform: "web",
          decision: "denied",
          reason:
            error instanceof HostToolDispatchError
              ? `${error.stage}: ${error.message}`
              : reason,
        });
      }
      this.events.onToolResult?.(name, args, output.text, toolCall.id, output);
      return { result: output, changes: [], hadSideEffect: false };
    }
  }

  private async settleProjectPermission(
    callId: string,
    outcome: "succeeded" | "failed" | "aborted" | "stale",
    errorCode?: string,
  ): Promise<void> {
    this.permissionImplementationCalls.delete(callId);
    const permit = this.permissionPermits.get(callId);
    if (!permit || !this.projectPermissionSession) return;
    this.permissionPermits.delete(callId);
    try {
      await this.projectPermissionSession.settle(permit, {
        outcome,
        ...(errorCode ? { errorCode } : {}),
      });
    } catch {
      // The destructive operation may already have happened. Final audit is
      // terminal and must never turn a completed call into a retryable error.
    }
  }

  private async executeAuthorizedTool(
    name: string,
    args: unknown,
    toolCallId: string,
    requiresProjectPermission: boolean,
  ): Promise<{
    result: ToolExecutionOutput;
    changes: FileChange[];
    hadSideEffect: boolean;
  }> {
    const outcome = await dispatchFsTool(name, args, this.files);
    if (!outcome) throw new Error("Unknown file tool: " + name);
    const next = outcome.newFiles;
    if (next) {
      this.ctrl?.signal.throwIfAborted();
      const denial = this.authorizeToolCall?.(name);
      if (denial) throw new Error(denial);
      if (requiresProjectPermission)
        this.assertProjectPermissionCommitCurrent(toolCallId);
      const validation = validateProjectFiles(next);
      if (!validation.ok) throw new Error(validation.error);
      const invalid = staticProjectError(next);
      if (invalid) throw new Error(invalid);
      const unsupported = Object.keys(next).find(
        (path) => next[path] !== this.files[path] && !isStaticSource(path),
      );
      if (unsupported)
        throw new Error(
          "Unsupported file in the static profile: " + unsupported,
        );
      this.commitProjectFiles(next);
    }
    const normalized = normalizeToolResultForModel(outcome.result);
    const result = normalizeToolExecutionOutput(normalized.result);
    this.events.onToolResult?.(name, args, result.text, toolCallId, result);
    return {
      result,
      changes: outcome.changes,
      hadSideEffect: outcome.changes.length > 0,
    };
  }
}
