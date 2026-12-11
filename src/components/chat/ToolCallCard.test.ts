import { describe, expect, it } from "vitest";
import { classifyToolCardStatus } from "./ToolCallCard";
import { CANCELLED_TOOL_OUTPUT_KIND } from "../../lib/ai/run-guard";

describe("file tool statuses", () => {
  it("classifies text and cancellation", () => {
    expect(classifyToolCardStatus("write_file", "")).toBe("running");
    expect(classifyToolCardStatus("write_file", "OK")).toBe("completed");
    expect(classifyToolCardStatus("write_file", "Error: bad path")).toBe(
      "failed",
    );
    expect(
      classifyToolCardStatus("write_file", "stopped", {
        text: "stopped",
        structuredContent: {
          kind: CANCELLED_TOOL_OUTPUT_KIND,
          reason: "user-stopped",
        },
      }),
    ).toBe("aborted");
  });
});
