import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Message } from "../ai/generator-types";
import { en } from "../../i18n/en";
import { zh } from "../../i18n/zh";
import type { ThinkingBlock } from "../../types";
import { HOST_TOOL_RECORDS } from "../ai/tools-schema";

function createStorageStub(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe("mergeMessages", () => {
  beforeAll(() => {
    vi.stubGlobal("localStorage", createStorageStub());
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("renders a resumed conversation containing null tool arguments", async () => {
    const { mergeMessages } = await import("./merge-messages");
    const messages: Message[] = [
      { role: "user", content: "Continue the previous work" },
      {
        role: "assistant",
        content: "Checking the project",
        tool_calls: [
          {
            id: "null-arguments",
            type: "function",
            function: { name: "project_health_check", arguments: "null" },
          },
        ],
      },
      {
        role: "tool",
        tool_call_id: "null-arguments",
        content: "Invalid tool arguments",
      },
    ];
    const original = structuredClone(messages);
    const merged = mergeMessages(messages, en);
    expect(merged[1].blocks).toContainEqual(
      expect.objectContaining({
        type: "tool",
        toolCallId: "null-arguments",
        path: "",
        rawArgs: {},
        result: "Invalid tool arguments",
      }),
    );
    expect(messages).toEqual(original);
  });

  it.each(["null", "[]", "true", "42", '"text"', "", "{unfinished"])(
    "handles non-object or incomplete tool arguments %s across display branches",
    async (arguments_) => {
      const { mergeMessages } = await import("./merge-messages");
      for (const name of ["read_files", "historical_tool"]) {
        const merged = mergeMessages(
          [
            {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "call",
                  type: "function",
                  function: { name, arguments: arguments_ },
                },
              ],
            },
          ],
          en,
        );
        expect(merged[0].blocks[0]).toMatchObject({
          type: "tool",
          path: "",
          rawArgs: {},
        });
      }
    },
  );

  it("normalizes path display fields without altering valid raw arguments", async () => {
    const { mergeMessages } = await import("./merge-messages");
    for (const path of [null, 42, { value: "src/App.tsx" }, "src/App.tsx"]) {
      const args = {
        path,
        paths: ["src/App.tsx", null, 42, "styles.css"],
        detail: { enabled: true },
      };
      const merged = mergeMessages(
        [
          {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call",
                type: "function",
                function: {
                  name: "read_files",
                  arguments: JSON.stringify(args),
                },
              },
            ],
          },
        ],
        en,
      );
      expect(merged[0].blocks[0]).toMatchObject({
        type: "tool",
        path: typeof path === "string" ? path : "",
        paths: ["src/App.tsx", "styles.css"],
        rawArgs: args,
      });
    }
  });

  it("keeps separately submitted updates as individual user messages", async () => {
    const { mergeMessages } = await import("./merge-messages");
    const messages: Message[] = [
      { role: "user", content: "Original request" },
      {
        role: "user",
        content: "Use blue",
        metadata: { instructionId: "update-1" },
      },
      {
        role: "user",
        content: "Keep the layout",
        metadata: { instructionId: "update-2" },
      },
    ];
    const merged = mergeMessages(messages);
    expect(merged.map((message) => message.id)).toEqual([
      "user-0",
      "user-1",
      "user-2",
    ]);
    expect(merged.map((message) => message.instructionId)).toEqual([
      undefined,
      "update-1",
      "update-2",
    ]);
    expect(messages).toHaveLength(3);
  });

  it("allows withdrawal through hidden records but not through visible activity", async () => {
    const { findWithdrawableUserMessageIndex } =
      await import("./merge-messages");
    const user: Message = { role: "user", content: "Build the app" };
    const hiddenTail: Message[] = [
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "memory-call",
            type: "function",
            function: { name: "manage_memories", arguments: "{}" },
          },
        ],
      },
      { role: "tool", tool_call_id: "memory-call", content: "OK" },
    ];

    expect(findWithdrawableUserMessageIndex([user, ...hiddenTail])).toBe(0);
    expect(
      findWithdrawableUserMessageIndex([
        user,
        { role: "assistant", content: "I started working." },
      ]),
    ).toBeNull();
    expect(
      findWithdrawableUserMessageIndex([
        user,
        {
          role: "user",
          content: "",
          metadata: { origin: "design_review", reviewJobId: "review-1" },
        },
      ]),
    ).toBeNull();
  });

  it("groups user attachments and hides background memory tool calls", async () => {
    const { mergeMessages } = await import("./merge-messages");
    const messages: Message[] = [
      {
        role: "user",
        content: [
          { type: "text", text: "Build a dashboard" },
          {
            type: "image_url",
            image_url: { url: "data:image/png;base64,abc" },
          },
          { type: "text", text: "[File: spec.txt | 12]\nHello world!" },
        ],
      },
      {
        role: "assistant",
        content: "I'll update the files.",
        tool_calls: [
          {
            id: "call-memory",
            type: "function",
            function: {
              name: "manage_memories",
              arguments: '{"operations":[]}',
            },
          },
          {
            id: "call-patch",
            type: "function",
            function: {
              name: "patch_file",
              arguments: '{"path":"src/App.tsx","patches":[]}',
            },
          },
        ],
      },
      {
        role: "tool",
        tool_call_id: "call-memory",
        content: "OK",
      },
      {
        role: "tool",
        tool_call_id: "call-patch",
        content: "OK — modified: src/App.tsx",
      },
    ];

    const merged = mergeMessages(messages);

    expect(merged).toHaveLength(2);
    expect(merged[0].role).toBe("user");
    expect(merged[0].blocks.map((b) => b.type)).toEqual([
      "text",
      "image",
      "file",
    ]);
    expect(merged[1].role).toBe("assistant");
    expect(
      merged[1].blocks.some(
        (block) =>
          block.type === "tool" && block.toolName === "manage_memories",
      ),
    ).toBe(false);
    expect(
      merged[1].blocks.some(
        (block) => block.type === "tool" && block.toolName === "patch_file",
      ),
    ).toBe(true);
  });

  it("keeps automatic Design Review records as dedicated UI-only blocks", async () => {
    const { mergeMessages } = await import("./merge-messages");
    const merged = mergeMessages([
      {
        role: "user",
        content: "",
        metadata: {
          origin: "design_review",
          reviewJobId: "review-1",
          reviewSummary: {
            status: "succeeded",
            findingCount: 2,
            stale: false,
          },
        },
      },
    ]);

    expect(merged).toEqual([
      expect.objectContaining({
        role: "user",
        blocks: [],
        origin: "design_review",
        reviewJobId: "review-1",
        reviewSummary: {
          status: "succeeded",
          findingCount: 2,
          stale: false,
        },
      }),
    ]);
  });

  it("keeps each assistant thinking phase in its original tool-loop position", async () => {
    const { mergeMessages } = await import("./merge-messages");
    const messages: Message[] = [
      {
        role: "assistant",
        content: null,
        thinking: "Inspect the current implementation.",
        tool_calls: [
          {
            id: "read-current",
            type: "function",
            function: {
              name: "read_file",
              arguments: '{"path":"src/App.tsx"}',
            },
          },
        ],
      },
      {
        role: "tool",
        tool_call_id: "read-current",
        content: "export default function App() {}",
      },
      {
        role: "assistant",
        content: "The implementation is ready.",
        thinking: "Verify the focused change.",
      },
    ];

    const blocks = mergeMessages(messages, en)[0].blocks;

    expect(blocks.map((block) => block.type)).toEqual([
      "thinking",
      "tool",
      "thinking",
      "text",
    ]);
    expect(
      blocks
        .filter((block): block is ThinkingBlock => block.type === "thinking")
        .map((block) => ({ id: block.id, content: block.content })),
    ).toEqual([
      {
        id: "thinking-0",
        content: "Inspect the current implementation.",
      },
      { id: "thinking-2", content: "Verify the focused change." },
    ]);
  });

  it("covers every registered file tool with both locales", () => {
    const registeredVisibleTools = HOST_TOOL_RECORDS.map(
      (record) => record.name,
    );
    for (const name of registeredVisibleTools) {
      expect(zh.tool.names).toHaveProperty(name);
      expect(en.tool.names).toHaveProperty(name);
    }
  });

  it("keeps tool titles independent from path, template, query, and count arguments", async () => {
    const { mergeMessages } = await import("./merge-messages");
    const messages: Message[] = [
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "init",
            type: "function",
            function: {
              name: "init_project",
              arguments: '{"template":"react-ts"}',
            },
          },
          {
            id: "patch",
            type: "function",
            function: {
              name: "patch_file",
              arguments:
                '{"path":"src/App.tsx","patches":[{"search":"old","replace":"new"}]}',
            },
          },
          {
            id: "read",
            type: "function",
            function: {
              name: "read_files",
              arguments: '{"paths":["src/App.tsx","src/main.tsx"]}',
            },
          },
          {
            id: "npm",
            type: "function",
            function: {
              name: "search_npm_packages",
              arguments: '{"packageName":"react"}',
            },
          },
          {
            id: "reader",
            type: "function",
            function: {
              name: "web_reader",
              arguments: '{"urls":["https://example.com"]}',
            },
          },
          {
            id: "subagent",
            type: "function",
            function: {
              name: "dispatch_subagent",
              arguments:
                '{"subagent":"code-reviewer","task":"Investigate the latest changes"}',
            },
          },
        ],
      },
    ];

    const blocks = mergeMessages(messages, zh)[0].blocks.filter(
      (block) => block.type === "tool",
    );

    expect(blocks.map((block) => block.title)).toEqual([
      "init_project",
      "修改文件",
      "读取文件",
      "search_npm_packages",
      "web_reader",
      "dispatch_subagent",
    ]);
    expect(blocks[1]).toMatchObject({ path: "src/App.tsx" });
    expect(blocks[2]).toMatchObject({
      paths: ["src/App.tsx", "src/main.tsx"],
    });
  });
});
