// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSettingsStore } from "../../store/settings";
import { GeneratingIndicator } from "./GeneratingIndicator";

describe("GeneratingIndicator", () => {
  beforeEach(() => {
    useSettingsStore.setState((state) => ({
      system: { ...state.system, language: "en" },
    }));
  });

  it("announces the current operation and changes when the agent reports a check", () => {
    const { rerender } = render(
      <GeneratingIndicator
        busy
        activity={{ conversationId: "test", phase: "reading" }}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Inspecting project files…",
    );
    rerender(
      <GeneratingIndicator
        busy
        activity={{ conversationId: "test", phase: "checking" }}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Checking the project…",
    );
  });

  it("reports a stopped run without claiming a completed check", () => {
    vi.useFakeTimers();
    try {
      render(
        <GeneratingIndicator
          busy={false}
          activity={{ conversationId: "test", phase: "stopped" }}
        />,
      );
      vi.advanceTimersByTime(10_000);
      expect(screen.getByRole("status")).toHaveTextContent(
        "Generation stopped",
      );
      expect(
        screen.queryByText("Runtime check passed"),
      ).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
