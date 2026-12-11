// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMemoryStore } from "../../../store/memory";
import { useConversationStore } from "../../../store/conversation";
import { useSettingsStore } from "../../../store/settings";
import { systemDefaults } from "../../../store/settings/system";

import { useSnapshotStore } from "../../../store/snapshot";
import { StorageTab } from "./StorageTab";

vi.mock("../../../lib/storage/registry", () => ({
  estimateStorageDomains: vi.fn(async () => ({
    attachments: { bytes: 0, items: 0 },
    projectAssets: { bytes: 1536, items: 3 },
    projectArchives: { bytes: 1024, items: 1 },
  })),
}));

vi.mock("../../../lib/utils/storage-governance", async (importOriginal) => {
  const original =
    await importOriginal<
      typeof import("../../../lib/utils/storage-governance")
    >();
  return {
    ...original,
    analyzeStorage: () => ({
      totalBytes: 0,
      conversations: {
        count: 0,
        archivedCount: 0,
        emptyCount: 0,
        bytes: 0,
        messagesCount: 0,
        messagesBytes: 0,
        projectFileCount: 0,
        projectFilesBytes: 0,
        compressedContextBytes: 0,
      },
      snapshots: { count: 0, bytes: 0, checkpointCount: 0, patchCount: 0 },
      memories: { count: 0, bytes: 0 },
      cleanup: {
        archivedConversationIds: [],
        emptyConversationIds: [],
        prunableSnapshotCount: 0,
      },
    }),
  };
});

describe("StorageTab", () => {
  beforeEach(() => {
    useSettingsStore.setState({
      system: { ...systemDefaults, language: "en" },
    });
    useConversationStore.setState({ conversations: {}, activeId: null });
    useSnapshotStore.setState({ snapshots: {} });
    useMemoryStore.setState({ memories: [] });
  });

  it("includes project assets and archives in the item list and total", async () => {
    render(<StorageTab />);

    await waitFor(() => {
      expect(screen.getByText("Project images")).toBeInTheDocument();
    });
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("1.5 KB")).toBeInTheDocument();
    expect(screen.getByText("Project archives")).toBeInTheDocument();
    expect(screen.getByText("1.0 KB")).toBeInTheDocument();
    expect(screen.getByText("2.5 KB")).toBeInTheDocument();
    expect(screen.getByText("Reset Builder data")).toBeVisible();
  });
});
