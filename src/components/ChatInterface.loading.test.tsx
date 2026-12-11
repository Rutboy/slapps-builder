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

const baseProps = {
  layout: "mobile" as const,
  onOpenLibrary: vi.fn(),
  onOpenPrompt: vi.fn(),
  messages: [],
  isGenerating: true,
  hasConfiguredModelRuntime: true,
  onGenerate: vi.fn(async () => undefined),
  onStop: vi.fn(),
  onOpenSettings: vi.fn(),
  onSetFiles: vi.fn(),
  onOpenProjectImport: vi.fn(),
  files: {},
  onReloadPreview: vi.fn(),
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
    expect(screen.getByRole("status")).toHaveTextContent("Working…");
    expect(container.firstElementChild).toHaveClass(
      "min-h-0",
      "overflow-hidden",
    );
    expect(screen.getByRole("region", { name: "AI chat" })).toContainElement(
      screen.getByRole("status"),
    );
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

    expect(screen.getByText("Connect an AI model")).toBeInTheDocument();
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

    expect(screen.queryByText("Connect an AI model")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send message" })).toBeVisible();
  });
});
