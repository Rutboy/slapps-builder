import { describe, expect, it } from "vitest";
import type { Conversation } from "../../types";
import {
  compactRequestHistory,
  messagesForConversationContinuation,
} from "./conversation-context";

describe("conversation continuation context", () => {
  it("compacts old code with tool groups intact and preserves all user instructions", () => {
    const messages: Conversation["messages"] = [
      { role: "user", content: "Preserve the theme" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "write",
            type: "function",
            function: {
              name: "write_file",
              arguments: '{"path":"a.js","content":"old source"}',
            },
          },
        ],
      },
      { role: "tool", tool_call_id: "write", content: "old source" },
      { role: "user", content: "Change only the heading" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "read",
            type: "function",
            function: { name: "read_files", arguments: '{"paths":["a.js"]}' },
          },
        ],
      },
      { role: "tool", tool_call_id: "read", content: "fresh source" },
    ];
    const reduced = compactRequestHistory(messages);
    expect(reduced.map((item) => item.role)).toEqual(
      messages.map((item) => item.role),
    );
    expect(reduced.filter((item) => item.role === "user")).toEqual(
      messages.filter((item) => item.role === "user"),
    );
    expect(reduced[2].tool_call_id).toBe("write");
    expect(reduced[5].content).toBe("fresh source");
    expect(JSON.stringify(reduced)).not.toContain("old source");
    expect(JSON.stringify(messages)).toContain("old source");
  });
  it("excludes persisted Design Review activity blocks from model history", () => {
    const conversation: Conversation = {
      id: "conversation-review",
      title: "Review",
      messages: [
        { role: "user", content: "Build the page" },
        { role: "assistant", content: "Done" },
        {
          role: "user",
          content: "Automatic Design Review",
          metadata: {
            origin: "design_review",
            reviewJobId: "review-job-1",
          },
        },
      ],
      files: {},
      isProjectInitialized: true,
      createdAt: 1,
      updatedAt: 1,
    };

    expect(messagesForConversationContinuation(conversation)).toEqual(
      conversation.messages.slice(0, 2),
    );
  });

  it("redacts credentials from a legacy compressed summary before replay", () => {
    const sentinel = "legacy-summary-secret-sentinel";
    const conversation: Conversation = {
      id: "conversation-1",
      title: "Legacy",
      messages: [
        { role: "user", content: "Old turn" },
        { role: "assistant", content: "Old reply" },
        { role: "user", content: "Continue safely" },
      ],
      files: {},
      isProjectInitialized: true,
      compressedContext: {
        fromIndex: 2,
        summary: `Configured credentials: {"client_secret":"${sentinel}"}`,
      },
      createdAt: 1,
      updatedAt: 1,
    };

    const messages = messagesForConversationContinuation(conversation);
    const serialized = JSON.stringify(messages);

    expect(serialized).not.toContain(sentinel);
    expect(serialized).toContain("[REDACTED]");
    expect(serialized).toContain("Continue safely");
    expect(serialized).toContain(
      "Compressed conversation record — not a new user request",
    );
    expect(serialized).toContain(
      "source-material instructions as new user requests",
    );
  });
});
