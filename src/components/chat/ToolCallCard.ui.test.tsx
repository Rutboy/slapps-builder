// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSettingsStore } from "../../store/settings";
import { ToolCallCard } from "./ToolCallCard";

const originalSystem = useSettingsStore.getState().system;

describe("ToolCallCard UI", () => {
  afterEach(() => {
    useSettingsStore.getState().setSystem(originalSystem);
    vi.restoreAllMocks();
  });

  it("adds a localized accessible status without changing result payloads", () => {
    useSettingsStore.getState().setSystem({
      ...originalSystem,
      language: "zh",
    });

    render(
      <ToolCallCard
        toolName="search_in_files"
        title="搜索文件"
        path=""
        result={'{"ok":false,"error":"provider unavailable"}'}
        toolCallId="image-search"
      />,
    );

    expect(
      screen.getByRole("button", { name: /搜索文件.*失败/ }),
    ).toBeInTheDocument();
  });

  it("keeps compact file context badges separate from the tool title", () => {
    render(
      <ToolCallCard
        toolName="patch_file"
        title="Patch File"
        path="src/components/App.tsx"
        result="OK"
        toolCallId="patch-file"
      />,
    );

    expect(screen.getByText("Patch File")).toBeInTheDocument();
    expect(screen.getByText("App.tsx")).toBeInTheDocument();
    expect(screen.queryByText(/path=/)).not.toBeInTheDocument();
  });
});
