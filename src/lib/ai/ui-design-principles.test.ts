import { describe, expect, it } from "vitest";
import { WebAppGenerator } from "./generator";

describe("shared visual guidance", () => {
  it("includes the visual guidance once alongside the static rules", () => {
    const generator = new WebAppGenerator({
      apiBaseUrl: "https://example.test",
      apiKey: "test",
      model: "test",
    });
    const content = generator.getSystemContent();
    expect(content.match(/<ui_design_principles>/g)).toHaveLength(1);
    expect(content).toContain("vanilla JavaScript");
  });
});
