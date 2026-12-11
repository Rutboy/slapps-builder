// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../../ui/tooltip";
import { useSettingsStore } from "../../../store/settings";
import { aiDefaults } from "../../../store/settings/ai";
import { ModelTab } from "./ModelTab";
import { DEFAULT_OPENAI_MODEL } from "../../../lib/ai/provider-config";

describe("API provider settings", () => {
  beforeEach(() => {
    Element.prototype.hasPointerCapture = vi.fn(() => false);
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    Element.prototype.scrollIntoView = vi.fn();
    useSettingsStore.setState((state) => ({
      system: { ...state.system, language: "en" },
    }));
  });
  it("sets the OpenAI-family default when the API type changes", async () => {
    const user = userEvent.setup();
    const setFormData = vi.fn();
    render(
      <TooltipProvider>
        <ModelTab
          formData={{
            ...aiDefaults,
            apiType: "anthropic",
            apiBaseUrl: "https://api.anthropic.com",
            model: "claude-custom",
          }}
          setFormData={setFormData}
        />
      </TooltipProvider>,
    );

    await user.click(screen.getByRole("combobox", { name: "API Type" }));
    await user.click(
      screen.getByRole("option", { name: /OpenAI Compatible/i }),
    );

    expect(setFormData).toHaveBeenCalledWith(
      expect.objectContaining({
        apiType: "openai-compatible",
        apiBaseUrl: "http://localhost:11434",
        model: DEFAULT_OPENAI_MODEL,
      }),
    );
  });
});
