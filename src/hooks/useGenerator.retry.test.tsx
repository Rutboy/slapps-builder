// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useConversationStore } from "../store/conversation";
import { useSettingsStore } from "../store/settings";
import { useSnapshotStore } from "../store/snapshot";
import { getT } from "../i18n";
import type {
  GenerateResult,
  GeneratorEvents,
  GeneratorOptions,
  ProjectFiles,
  WebAppGenerator,
} from "../lib/ai/generator";
import { useGenerator } from "./useGenerator";

const { createOpenAIGenerator } = vi.hoisted(() => ({
  createOpenAIGenerator: vi.fn(),
}));
vi.mock("../lib/ai/client", () => ({ createOpenAIGenerator }));
vi.mock("../lib/utils/smart-title", () => ({
  generateSmartTitle: async () => "",
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function resultFor(backend: FakeBackend): GenerateResult {
  return {
    files: backend.files,
    messages: [],
    aborted: false,
    maxIterationsReached: false,
    text: "",
  };
}

class FakeBackend {
  retryCalls = 0;
  abort = vi.fn();
  syncMessages = vi.fn();
  setSystemPromptSuffix = vi.fn();
  constructor(readonly files: ProjectFiles) {}
  generate =
    generateActionForNextBackend ?? (() => Promise.resolve(resultFor(this)));
  retry = async () => {
    this.retryCalls++;
    return this.retryAction(this);
  };
  retryAction =
    retryActionForNextBackend ??
    ((backend: FakeBackend) =>
      retryGateForNextBackend?.promise ?? Promise.resolve(resultFor(backend)));
}

let retryGateForNextBackend:
  ReturnType<typeof deferred<GenerateResult>> | undefined;
let generateActionForNextBackend: (() => Promise<GenerateResult>) | undefined;
let retryActionForNextBackend:
  ((backend: FakeBackend) => Promise<GenerateResult>) | undefined;
const records: Array<{
  backend: FakeBackend;
  events: GeneratorEvents;
  extras: GeneratorOptions;
}> = [];

function renderGenerator() {
  return renderHook(() => {
    const [isGenerating, setIsGenerating] = useState(false);
    const store = useConversationStore.getState();
    const settings = useSettingsStore.getState().ai;
    return {
      isGenerating,
      ...useGenerator({
        settings,
        setMessages: store.setMessages,
        setFiles: store.setFiles,
        setIsGenerating,
      }),
    };
  });
}

describe("useGenerator retry and cancellation", () => {
  beforeEach(() => {
    records.length = 0;
    retryGateForNextBackend = undefined;
    retryActionForNextBackend = undefined;
    generateActionForNextBackend = undefined;
    useConversationStore.setState({
      conversations: {},
      activeId: null,
      _hasHydrated: true,
    });
    useSnapshotStore.setState({ snapshots: {}, _hasHydrated: true });
    useSettingsStore.getState().setAI({
      apiType: "openai-compatible",
      apiKey: "test",
      apiBaseUrl: "https://example.test/v1",
      model: "test",
    });
    createOpenAIGenerator
      .mockReset()
      .mockImplementation((_config, events, files, extras) => {
        const backend = new FakeBackend(files);
        records.push({ backend, events, extras });
        return backend;
      });
  });
  it("shows a continuation notice instead of completion after reaching the tool budget", async () => {
    const conversationId = useConversationStore.getState().createConversation();
    const hook = renderGenerator();
    await act(async () => {
      await hook.result.current.generate("Build it");
    });
    retryActionForNextBackend = async (backend) => {
      const result = { ...resultFor(backend), maxIterationsReached: true };
      records.at(-1)?.events?.onComplete?.(result);
      return result;
    };

    await act(async () => {
      await hook.result.current.retry();
    });

    expect(hook.result.current.runState).toBe("idle");
    expect(hook.result.current.lastError).toBeNull();
    expect(
      useConversationStore
        .getState()
        .conversations[conversationId].messages.at(-1),
    ).toMatchObject({
      role: "assistant",
      content: getT().message.toolBudgetReached,
    });
    expect(records.at(-1)?.backend.retryCalls).toBe(1);
  });

  it("does not let a retry continue after switching conversations", async () => {
    const firstConversationId = useConversationStore
      .getState()
      .createConversation();
    useConversationStore
      .getState()
      .setFilesForConversation(firstConversationId, {
        "index.html": "export const App = () => 'first';",
      });
    const secondConversationId = useConversationStore
      .getState()
      .createConversation();
    useConversationStore
      .getState()
      .setFilesForConversation(secondConversationId, {
        "index.html": "export const App = () => 'second';",
      });
    useConversationStore.getState().switchConversation(firstConversationId);
    const hook = renderGenerator();
    const secondConversationBefore =
      useConversationStore.getState().conversations[secondConversationId];
    const retryDeferred = deferred<GenerateResult>();
    retryGateForNextBackend = retryDeferred;
    let retryPromise!: Promise<void>;

    await act(async () => {
      retryPromise = hook.result.current.retry();
      await waitFor(() => expect(records).toHaveLength(1));
    });
    expect(records).toHaveLength(1);

    await act(async () => {
      useConversationStore.getState().switchConversation(secondConversationId);
      retryDeferred.resolve(resultFor(records[0].backend));
      await retryPromise;
    });

    expect(records[0].backend.retryCalls).toBe(1);
    expect(useConversationStore.getState().activeId).toBe(secondConversationId);
    expect(
      useConversationStore.getState().conversations[secondConversationId],
    ).toEqual(secondConversationBefore);
    expect(hook.result.current.isGenerating).toBe(false);
  });

  it("rejects stopped instance events after another run starts in the same conversation", async () => {
    const conversationId = useConversationStore.getState().createConversation();
    const firstGate = deferred<GenerateResult>();
    const secondGate = deferred<GenerateResult>();
    generateActionForNextBackend = () => firstGate.promise;
    const hook = renderGenerator();
    let first!: Promise<void>;
    await act(async () => {
      first = hook.result.current.generate("First");
    });
    await waitFor(() => expect(records).toHaveLength(1));
    act(() => hook.result.current.stop());
    generateActionForNextBackend = () => secondGate.promise;
    let second!: Promise<void>;
    await act(async () => {
      second = hook.result.current.generate("Second");
    });
    await waitFor(() => expect(records).toHaveLength(2));
    const before =
      useConversationStore.getState().conversations[conversationId];
    act(() => {
      records[0].events?.onText?.("stale text");
      records[0].events?.onFileChange?.({ "stale.ts": "bad" }, []);
      records[0].events?.onError?.(new Error("old failure"));
      records[0].events?.onComplete?.(resultFor(records[0].backend));
    });
    expect(
      useConversationStore.getState().conversations[conversationId],
    ).toEqual(before);
    expect(hook.result.current.lastError).toBeNull();
    expect(hook.result.current.isGenerating).toBe(true);
    await act(async () => {
      firstGate.resolve(resultFor(records[0].backend));
      secondGate.resolve(resultFor(records[1].backend));
      await Promise.all([first, second]);
    });
  });

  it("persists supplements separately, commits once at the boundary, and cancels late ACKs", async () => {
    const conversationId = useConversationStore.getState().createConversation();
    const gate = deferred<GenerateResult>();
    generateActionForNextBackend = () => gate.promise;
    const hook = renderGenerator();
    let generation!: Promise<void>;
    await act(async () => {
      generation = hook.result.current.generate("Build");
    });
    await waitFor(() => expect(records).toHaveLength(1));
    let accepted = false;
    await act(async () => {
      accepted = await hook.result.current.enqueueInstruction("Use blue");
    });
    expect(accepted).toBe(true);
    const store = useConversationStore.getState();
    expect(store.conversations[conversationId].messages).toHaveLength(1);
    expect(
      store.conversations[conversationId].pendingUserInstructions?.[0],
    ).toMatchObject({ content: "Use blue", status: "queued" });
    const record = records[0];
    let batch!: Awaited<
      ReturnType<NonNullable<GeneratorOptions["userInstructions"]>["prepare"]>
    >;
    await act(async () => {
      batch = await record.extras.userInstructions!.prepare(
        record.backend as unknown as WebAppGenerator,
        new AbortController().signal,
      );
    });
    expect(batch?.instructions[0].message.content).toBe("Use blue");
    act(() => {
      expect(batch?.commit()).toBe(true);
      expect(batch?.commit()).toBe(false);
    });
    expect(
      useConversationStore
        .getState()
        .conversations[conversationId].messages.map((m) => m.content),
    ).toEqual(["Build", "Use blue"]);
    await act(async () => {
      await hook.result.current.enqueueInstruction("Also green");
      batch = await record.extras.userInstructions!.prepare(
        record.backend as unknown as WebAppGenerator,
        new AbortController().signal,
      );
    });
    act(() => hook.result.current.stop());
    expect(batch?.commit()).toBe(false);
    expect(
      useConversationStore.getState().conversations[conversationId]
        .pendingUserInstructions?.[0].status,
    ).toBe("cancelled");
    await act(async () => {
      gate.resolve(resultFor(record.backend));
      await generation;
    });
  });

  it("seals pending tool results on Stop and preserves completed assistant work", async () => {
    const conversationId = useConversationStore.getState().createConversation();
    const gate = deferred<GenerateResult>();
    generateActionForNextBackend = () => gate.promise;
    const hook = renderGenerator();
    let generation!: Promise<void>;
    await act(async () => {
      generation = hook.result.current.generate("Build");
    });
    await waitFor(() => expect(records).toHaveLength(1));
    act(() => {
      records[0].events?.onText?.("Retain this progress");
      records[0].events?.onToolCall?.("read_files", "pending");
      hook.result.current.stop();
    });
    const messages =
      useConversationStore.getState().conversations[conversationId].messages;
    expect(messages.some((m) => m.content === "Retain this progress")).toBe(
      true,
    );
    expect(messages.filter((m) => m.tool_call_id === "pending")).toHaveLength(
      1,
    );
    expect(messages.at(-1)?.toolOutput?.isError).toBe(true);
    await act(async () => {
      gate.resolve(resultFor(records[0].backend));
      await generation;
    });
  });
});
