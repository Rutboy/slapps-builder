// @vitest-environment jsdom

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui/tooltip";
import { useSettingsStore } from "../../store/settings";
import * as conversation from "../../store/conversation";
import { ChatHeader } from "./ChatHeader";

function renderHeader(
  permissionActivityCount: number,
  onOpenPermissionActivity = vi.fn(),
) {
  render(
    <TooltipProvider>
      <ChatHeader
        isGenerating={false}
        onOpenSettings={vi.fn()}
        onOpenLibrary={vi.fn()}
        onOpenPermissionActivity={onOpenPermissionActivity}
        onOpenSnapshotHistory={vi.fn()}
        permissionActivityCount={permissionActivityCount}
        snapshotCount={0}
      />
    </TooltipProvider>,
  );
  return onOpenPermissionActivity;
}

describe("ChatHeader permission activity", () => {
  beforeEach(() => {
    useSettingsStore.setState((state) => ({
      system: { ...state.system, language: "en" },
    }));
  });

  it("disables the permission activity button when the session has no entries", () => {
    renderHeader(0);

    expect(
      screen.getByRole("button", { name: "View permission activity" }),
    ).toBeDisabled();
  });

  it("reports a failed write without announcing a saved project", async () => {
    const flush = vi
      .spyOn(conversation, "flushConversationPersistence")
      .mockRejectedValueOnce(new Error("Fixture write failure"));
    try {
      renderHeader(0);
      await waitFor(() =>
        expect(screen.getByRole("status")).toHaveTextContent("Save failed."),
      );
      expect(
        screen.queryByText("Sources saved locally"),
      ).not.toBeInTheDocument();
    } finally {
      flush.mockRestore();
    }
  });

  it("opens permission activity when the current session has entries", async () => {
    const user = userEvent.setup();
    const onOpen = renderHeader(1);

    await user.click(
      screen.getByRole("button", { name: "View permission activity" }),
    );
    expect(onOpen).toHaveBeenCalledOnce();
  });
});
