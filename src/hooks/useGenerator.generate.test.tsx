// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_TITLE, useConversationStore } from "../store/conversation";
import { useSnapshotStore } from "../store/snapshot";
import { useSettingsStore } from "../store/settings";
import { useGenerator } from "./useGenerator";
import type { GeneratorEvents } from "../lib/ai/generator-types";

const { generateSmartTitle, hydrate, createGenerator } = vi.hoisted(() => ({
  generateSmartTitle: vi.fn(),
  hydrate: vi.fn(),
  createGenerator: vi.fn(),
}));
vi.mock("../lib/attachments/store", async (load) => ({
  ...(await load<typeof import("../lib/attachments/store")>()),
  hydrateMessageAttachments: hydrate,
  resolveAttachmentsForModel: async () => [],
}));
vi.mock("../lib/ai/client", () => ({ createOpenAIGenerator: createGenerator }));

vi.mock("../lib/utils/smart-title", () => ({ generateSmartTitle }));

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("useGenerator optimistic request lifecycle", () => {
  beforeEach(() => {
    hydrate.mockReset().mockImplementation(async (messages) => messages);
    createGenerator.mockReset().mockReturnValue({
      retry: vi.fn(async () => ({
        aborted: false,
        maxIterationsReached: false,
      })),
      generate: vi.fn(async () => ({
        aborted: false,
        maxIterationsReached: false,
      })),
      abort: vi.fn(),
      syncMessages: vi.fn(),
      setSystemPromptSuffix: vi.fn(),
    });
    useSettingsStore.getState().setAI({
      apiType: "openai-compatible",
      apiKey: "test",
      apiBaseUrl: "https://example.test/v1",
      model: "test",
    });
    generateSmartTitle.mockReset();
    generateSmartTitle.mockResolvedValue("First request title");
    useConversationStore.setState({
      conversations: {},
      activeId: null,
      _hasHydrated: true,
    });
    useSnapshotStore.setState({ snapshots: {}, _hasHydrated: true });
  });

  function renderGenerator() {
    const settingsState = useSettingsStore.getState();
    const settings = settingsState.ai;
    return renderHook(() => {
      const [isGenerating, setIsGenerating] = useState(false);
      const generator = useGenerator({
        settings,
        setMessages: useConversationStore.getState().setMessages,
        setFiles: useConversationStore.getState().setFiles,
        setIsGenerating,
      });
      return { ...generator, isGenerating };
    });
  }

  it("discards request preparation after a checkout within the same project", async () => {
    const state = useConversationStore.getState();
    const id = state.createConversation();
    state.setMessages([
      { role: "user", content: "Version B" },
      { role: "assistant", content: "Built B" },
    ]);
    state.setFiles({ "index.html": "B" });
    const assistant =
      useConversationStore.getState().conversations[id].messages[1];
    const checkpoint = useSnapshotStore
      .getState()
      .createSnapshot(id, `assistant-${assistant.id}`, { "index.html": "B" })!;
    state.setFiles({ "index.html": "C" });
    const preparation = deferred();
    hydrate.mockImplementationOnce(async (messages) => {
      await preparation.promise;
      return messages;
    });
    const hook = renderGenerator();
    let generation!: Promise<void>;
    await act(async () => {
      generation = hook.result.current.generate("Old pending request");
      await Promise.resolve();
    });
    act(() =>
      useConversationStore.getState().checkoutSnapshot(id, checkpoint.id),
    );
    expect(hook.result.current.isGenerating).toBe(false);
    const checkedOut = useConversationStore.getState().conversations[id];
    await act(async () => {
      preparation.resolve();
      await generation;
    });
    const restored = useConversationStore.getState().conversations[id];
    expect(restored.files).toEqual({ "index.html": "B" });
    expect(restored.messages).toEqual(checkedOut.messages);
    expect(
      restored.messages.some(
        (message) => message.content === "Old pending request",
      ),
    ).toBe(false);
  });

  it("shows the user message and loading before request preparation resolves", async () => {
    const conversationId = useConversationStore.getState().createConversation();
    const preparation = deferred();
    hydrate.mockImplementationOnce(async (messages) => {
      await preparation.promise;
      return messages;
    });
    const hook = renderGenerator();
    let generation!: Promise<void>;

    await act(async () => {
      generation = hook.result.current.generate("Build it");
      await Promise.resolve();
    });

    expect(hook.result.current.isGenerating).toBe(true);
    expect(
      useConversationStore.getState().conversations[conversationId].messages,
    ).toEqual([
      expect.objectContaining({
        role: "user",
        content: "Build it",
      }),
    ]);

    await act(async () => {
      preparation.resolve();
      await generation;
    });

    expect(hook.result.current.isGenerating).toBe(false);
    expect(
      useConversationStore.getState().conversations[conversationId].messages,
    ).toHaveLength(1);
  });

  it("keeps the optimistic message but prevents preparation from continuing after stop", async () => {
    const conversationId = useConversationStore.getState().createConversation();
    const preparation = deferred();
    hydrate.mockImplementationOnce(async (messages) => {
      await preparation.promise;
      return messages;
    });
    const hook = renderGenerator();
    let generation!: Promise<void>;

    await act(async () => {
      generation = hook.result.current.generate("Build it");
      await Promise.resolve();
    });
    expect(hydrate).toHaveBeenCalledOnce();

    act(() => hook.result.current.stop());
    expect(hook.result.current.isGenerating).toBe(false);

    await act(async () => {
      preparation.resolve();
      await generation;
    });

    expect(
      useConversationStore.getState().conversations[conversationId].messages,
    ).toEqual([expect.objectContaining({ role: "user", content: "Build it" })]);
  });

  it("withdraws the final visible user message through a hidden assistant tail", async () => {
    const conversationId = useConversationStore.getState().createConversation();
    const preparation = deferred();
    hydrate.mockImplementationOnce(async (messages) => {
      await preparation.promise;
      return messages;
    });
    const hook = renderGenerator();
    let generation!: Promise<void>;

    await act(async () => {
      generation = hook.result.current.generate("Refine this card", [
        {
          id: "attachment-1",
          type: "image",
          name: "reference.png",
          mimeType: "image/png",
          size: 42,
        },
      ]);
      await Promise.resolve();
    });

    act(() => {
      useConversationStore
        .getState()
        .setMessagesForConversation(conversationId, (messages) => [
          ...messages,
          { role: "assistant", content: null },
        ]);
    });

    let draft: ReturnType<typeof hook.result.current.withdrawLastUserMessage> =
      null;
    act(() => {
      draft = hook.result.current.withdrawLastUserMessage();
    });

    expect(draft).toEqual({
      content: "Refine this card",
      attachments: [
        {
          id: "attachment-1",
          type: "image",
          name: "reference.png",
          mimeType: "image/png",
          size: 42,
        },
      ],
    });
    expect(hook.result.current.isGenerating).toBe(false);
    expect(
      useConversationStore.getState().conversations[conversationId],
    ).toEqual(expect.objectContaining({ messages: [], title: DEFAULT_TITLE }));

    await act(async () => {
      preparation.resolve();
      await generation;
    });
    expect(
      useConversationStore.getState().conversations[conversationId].messages,
    ).toEqual([]);
  });

  it("derives the project title locally from the first request", async () => {
    const conversationId = useConversationStore.getState().createConversation();
    const preparation = deferred();
    hydrate.mockImplementationOnce(async (messages) => {
      await preparation.promise;
      return messages;
    });
    const hook = renderGenerator();
    let firstGeneration!: Promise<void>;

    await act(async () => {
      firstGeneration = hook.result.current.generate(
        "Build the analytics dashboard",
      );
      await Promise.resolve();
    });

    await vi.waitFor(() =>
      expect(
        useConversationStore.getState().conversations[conversationId].title,
      ).toBe("Build the analytics dashboard"),
    );

    await act(async () => {
      preparation.resolve();
      await firstGeneration;
      await hook.result.current.generate("Add a revenue chart");
    });

    expect(generateSmartTitle).not.toHaveBeenCalled();
  });

  it("names the first generated project from inert HTML and keeps its name on later edits", async () => {
    const conversationId = useConversationStore.getState().createConversation();
    const html = `<!doctype html><head>
      <!-- <title>Comment</title> -->
      <script>const text = "<title>Script</title>";</script>
      <template><title>Template</title></template>
      <TITLE data-note="a > b">  Income &amp; expenses&nbsp;\n overview </TITLE>
      <meta name="application-name" content="Secondary title">
      </head>`;
    const sources = [html, "<title>Renamed page</title>"];
    createGenerator.mockImplementation((_config, events: GeneratorEvents) => ({
      abort: vi.fn(),
      syncMessages: vi.fn(),
      setSystemPromptSuffix: vi.fn(),
      async generate() {
        const files = { "index.html": sources.shift()! };
        const result = { files, messages: [], text: "", aborted: false, maxIterationsReached: false };
        events.onFileChange?.(files, []);
        events.onComplete?.(result);
        return result;
      },
    }));
    const hook = renderGenerator();
    for (const prompt of ["Make a budget calculator", "Rename the page"]) {
      await act(async () => {
        await hook.result.current.generate(prompt);
      });
      expect(useConversationStore.getState().conversations[conversationId].title)
        .toBe("Income & expenses overview");
    }
    expect(generateSmartTitle).not.toHaveBeenCalled();
  });

  it("keeps a manual title set while the first generation is pending", async () => {
    const conversationId = useConversationStore.getState().createConversation();
    const hook = renderGenerator();
    createGenerator.mockImplementation((_config, events: GeneratorEvents) => ({
      abort: vi.fn(),
      syncMessages: vi.fn(),
      setSystemPromptSuffix: vi.fn(),
      async generate() {
        useConversationStore.getState().renameConversation(conversationId, "Make a planner");
        const files = { "index.html": "<title>Weekly planner</title>" };
        const result = { files, messages: [], text: "", aborted: false, maxIterationsReached: false };
        events.onFileChange?.(files, []);
        events.onComplete?.(result);
        return result;
      },
    }));
    await act(async () => {
      await hook.result.current.generate("Make a planner");
    });
    expect(useConversationStore.getState().conversations[conversationId].title)
      .toBe("Make a planner");
  });

  it("resets the local title after withdrawing the first request", async () => {
    const conversationId = useConversationStore.getState().createConversation();
    const preparation = deferred();
    hydrate.mockImplementationOnce(async (messages) => {
      await preparation.promise;
      return messages;
    });
    const hook = renderGenerator();
    let generation!: Promise<void>;

    await act(async () => {
      generation = hook.result.current.generate("Temporary request");
      await Promise.resolve();
    });
    await vi.waitFor(() =>
      expect(
        useConversationStore.getState().conversations[conversationId].title,
      ).toBe("Temporary request"),
    );
    act(() => {
      hook.result.current.withdrawLastUserMessage();
    });
    expect(
      useConversationStore.getState().conversations[conversationId].title,
    ).toBe(DEFAULT_TITLE);
    await act(async () => {
      preparation.resolve();
      await generation;
    });
  });

  it("recovers a default title from the original request on a later turn", async () => {
    const conversationId = useConversationStore.getState().createConversation();
    useConversationStore
      .getState()
      .setMessages([{ role: "user", content: "Original dashboard request" }]);
    const hook = renderGenerator();

    await act(async () => {
      await hook.result.current.generate("Follow-up chart request");
    });

    expect(generateSmartTitle).not.toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(
        useConversationStore.getState().conversations[conversationId].title,
      ).toBe("Original dashboard request"),
    );
  });
  it("accepts supplements during preparation and retains them cancelled after Stop", async () => {
    const conversationId = useConversationStore.getState().createConversation();
    const preparation = deferred();
    hydrate.mockImplementationOnce(async (messages) => {
      await preparation.promise;
      return messages;
    });
    const hook = renderGenerator();
    let generation!: Promise<void>;
    await act(async () => {
      generation = hook.result.current.generate("Build");
    });
    await act(async () => {
      expect(
        await hook.result.current.enqueueInstruction("Keep the header"),
      ).toBe(true);
    });
    expect(
      useConversationStore.getState().conversations[conversationId].messages,
    ).toHaveLength(1);
    expect(
      useConversationStore.getState().conversations[conversationId]
        .pendingUserInstructions?.[0].status,
    ).toBe("queued");
    act(() => hook.result.current.stop());
    expect(
      useConversationStore.getState().conversations[conversationId]
        .pendingUserInstructions?.[0].status,
    ).toBe("cancelled");
    await act(async () => {
      preparation.resolve();
      await generation;
    });
  });
});
