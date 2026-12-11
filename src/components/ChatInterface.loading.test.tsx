// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useSettingsStore } from "../store/settings";
import { ChatInterface } from "./ChatInterface";

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: () => ({
    getTotalSize: () => 0,
    getVirtualItems: () => [],
    measureElement: vi.fn(),
  }),
}));

vi.mock("./chat/ChatHeader", () => ({
  ChatHeader: () => <button type="button">Header action</button>,
}));
vi.mock("./chat/ChatInput", () => ({
  ChatInput: () => <button type="button">Send message</button>,
}));
vi.mock("./chat/EmptyState", () => ({ EmptyState: () => null }));

const baseProps = {
  messages: [],
  isGenerating: true,
  hasConfiguredModelRuntime: true,
  onGenerate: vi.fn(async () => undefined),
  onStop: vi.fn(),
  onOpenSettings: vi.fn(),
  onSetFiles: vi.fn(),
  onImportProject: vi.fn(() => ({ ok: true as const })),
  files: {},
  template: "vite-react-ts",
  previewMode: "sandpack" as const,
  onReloadPreview: vi.fn(),
  isProjectInitialized: false,
  showInlinePreview: false,
  onCompressContext: vi.fn(async () => undefined),
  onRetry: vi.fn(async () => undefined),
  onContinue: vi.fn(async () => undefined),
};

describe("ChatInterface generation loading", () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    useSettingsStore.setState((state) => ({
      system: { ...state.system, language: "en" },
    }));
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn(() => ({
        matches: true,
        media: "(prefers-reduced-motion: reduce)",
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  it("hides loading while any interactive tool is waiting for the user", () => {
    const { container } = render(<ChatInterface {...baseProps} />);
    expect(screen.getByRole("status")).toHaveTextContent("Thinking…");
    expect(container.firstElementChild).toHaveClass(
      "min-h-0",
      "overflow-hidden",
    );
    expect(
      screen.getByRole("status").closest("[data-radix-scroll-area-viewport]"),
    ).toHaveClass("app-scroll-area-viewport");
  });

  it("shows a model configuration warning when settings are missing", async () => {
    const user = userEvent.setup();
    const onOpenSettings = vi.fn();
    const { rerender } = render(
      <ChatInterface
        {...baseProps}
        isGenerating={false}
        hasConfiguredModelRuntime={false}
        onOpenSettings={onOpenSettings}
      />,
    );

    expect(
      screen.getByText("AI Model Configuration Required"),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open Settings" }));
    expect(onOpenSettings).toHaveBeenCalledOnce();

    rerender(
      <ChatInterface
        {...baseProps}
        isGenerating={false}
        hasConfiguredModelRuntime
        onOpenSettings={onOpenSettings}
      />,
    );

    expect(
      screen.queryByText("AI Model Configuration Required"),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send message" })).toBeVisible();
  });
});
