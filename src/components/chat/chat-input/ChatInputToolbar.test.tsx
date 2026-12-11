// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSettingsStore } from "../../../store/settings";

import { TooltipProvider } from "../../ui/tooltip";
import { ChatInputToolbar } from "./ChatInputToolbar";

const baseProps = {
  onPickImage: vi.fn(),
  onPickFile: vi.fn(),
  onUploadProject: vi.fn(),
  onManageSkills: undefined,
  onManageMcp: undefined,
  skillsAvailable: false,
  skillsInitializing: false,
  workspaceMode: "auto" as const,
  setWorkspaceMode: vi.fn(),
  isGenerating: false,
  hasContent: false,
  isHoveringStop: false,
  onHoveringStopChange: vi.fn(),
  onStop: vi.fn(),
};

describe("ChatInputToolbar project upload", () => {
  beforeEach(() => {
    Element.prototype.hasPointerCapture = vi.fn(() => false);
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    useSettingsStore.setState((state) => ({
      system: { ...state.system, language: "en" },
    }));
  });

  it("exposes upload project from the attachment menu", async () => {
    const user = userEvent.setup();
    const onUploadProject = vi.fn();
    render(
      <TooltipProvider>
        <ChatInputToolbar {...baseProps} onUploadProject={onUploadProject} />
      </TooltipProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Add attachment" }));
    await user.click(screen.getByRole("menuitem", { name: /upload project/i }));
    expect(onUploadProject).toHaveBeenCalledOnce();
  });

  it("disables project upload while generation is active", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <ChatInputToolbar
          {...baseProps}
          isGenerating
          onUploadProject={vi.fn()}
        />
      </TooltipProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Add attachment" }));
    expect(
      screen.getByRole("menuitem", { name: /upload project/i }),
    ).toHaveAttribute("data-disabled");
  });

  it("switches the single runtime action between Stop and Send", async () => {
    const onStop = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(
      <TooltipProvider>
        <ChatInputToolbar {...baseProps} isGenerating onStop={onStop} />
      </TooltipProvider>,
    );
    expect(screen.getByRole("button", { name: "Stop" })).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Send" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(onStop).toHaveBeenCalledOnce();

    rerender(
      <TooltipProvider>
        <ChatInputToolbar
          {...baseProps}
          isGenerating
          hasContent
          onStop={onStop}
        />
      </TooltipProvider>,
    );
    expect(screen.getByRole("button", { name: "Send" })).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Stop" }),
    ).not.toBeInTheDocument();

    rerender(
      <TooltipProvider>
        <ChatInputToolbar
          {...baseProps}
          isGenerating
          hasContent
          isProcessingImages
          onStop={onStop}
        />
      </TooltipProvider>,
    );
    expect(screen.getByRole("button", { name: "Stop" })).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Send" }),
    ).not.toBeInTheDocument();
  });

  it("exposes the stop action through the same tooltip contract", () => {
    render(
      <TooltipProvider>
        <ChatInputToolbar
          {...baseProps}
          onUploadProject={vi.fn()}
          isGenerating
        />
      </TooltipProvider>,
    );

    const stop = screen.getByRole("button", { name: "Stop" });
    expect(stop).toHaveClass("size-7");
    const square = stop.querySelector(".lucide-square");
    expect(square).toHaveAttribute("width", "10");
    expect(square).toHaveAttribute("height", "10");
    expect(
      stop.closest<HTMLElement>('[data-slot="tooltip-trigger"]'),
    ).not.toBeNull();
  });
});
