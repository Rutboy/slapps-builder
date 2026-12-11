// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui/tooltip";
import { useSettingsStore } from "../../store/settings";
import { ViewToolbar } from "./ViewToolbar";

describe("ViewToolbar preview availability", () => {
  beforeEach(() => {
    useSettingsStore.setState((state) => ({
      system: { ...state.system, language: "en" },
    }));
  });

  it("hard reloads the preview through an explicit toolbar action", async () => {
    const user = userEvent.setup();
    const onReloadPreview = vi.fn();
    render(
      <TooltipProvider>
        <ViewToolbar
          viewMode="preview"
          onViewModeChange={vi.fn()}
          deviceSize="desktop"
          onDeviceSizeChange={vi.fn()}
          files={{ "index.html": "<body />" }}
          onReloadPreview={onReloadPreview}
        />
      </TooltipProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Reload preview" }));
    expect(onReloadPreview).toHaveBeenCalledOnce();
  });
});
