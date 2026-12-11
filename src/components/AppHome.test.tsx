// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AppHome } from "./AppHome";
import { TooltipProvider } from "./ui/tooltip";
import { useSettingsStore } from "../store/settings";

vi.mock("./chat/ChatInput", () => ({
  ChatInput: () => <textarea aria-label="App idea" />,
}));
vi.mock("./chat/SessionList", () => ({
  SessionList: () => <section id="app-library" aria-label="My apps" />,
}));

describe("Library navigation", () => {
  it("makes the library and settings reachable from the main screen", async () => {
    useSettingsStore.setState((s) => ({
      system: { ...s.system, language: "en" },
    }));
    const user = userEvent.setup();
    const onSettings = vi.fn();
    render(
      <TooltipProvider>
        <AppHome
          hasConfiguredModel={false}
          focusPrompt={0}
          input=""
          onChange={vi.fn()}
          attachments={[]}
          onAttachmentsChange={vi.fn()}
          onCreate={vi.fn()}
          onBlank={vi.fn()}
          onImport={vi.fn()}
          onSettings={onSettings}
          onEdit={vi.fn()}
          onLaunch={vi.fn()}
        />
      </TooltipProvider>,
    );
    const link = screen.getByRole("link", { name: "My apps" });
    const main = screen.getByRole("main");
    expect(link).toHaveAttribute("href", "#app-library");
    expect(within(main).getByRole("region", { name: "My apps" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: /^Settings$/ }));
    expect(onSettings).toHaveBeenCalledOnce();
  });
});
