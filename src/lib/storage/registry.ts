import { useConversationStore } from "../../store/conversation";
import { useMemoryStore } from "../../store/memory";
import { useSettingsStore } from "../../store/settings";
import { useSnapshotStore } from "../../store/snapshot";
import {
  clearAttachmentStorage,
  estimateAttachmentStorage,
} from "../attachments/store";
import { clearPermissionActivity } from "../security/activity-log";
import { redactStorageExport } from "./export-redaction";
import {
  clearProjectAssetStorage,
  estimateProjectAssetStorage,
  withProjectAssetOwnershipLock,
} from "../project-assets/core";

import {
  clearProjectArchiveStorage,
  estimateProjectArchiveStorage,
} from "../project-archives/service";
import { useProjectArchiveStore } from "../../store/project-archives";

export interface StorageEstimate {
  bytes: number;
  items: number;
  error?: string;
}

export interface StorageDomain {
  id:
    | "settings"
    | "conversations"
    | "snapshots"
    | "memories"
    | "attachments"
    | "projectAssets"
    | "projectArchives";
  estimate(): Promise<StorageEstimate>;
  clear(): Promise<void>;
  export(): Promise<unknown>;
}

export interface StorageClearFailure {
  id: StorageDomain["id"];
  error: string;
}

export interface StorageClearSkip {
  id: StorageDomain["id"];
  reason: string;
}

export interface StorageClearResult {
  cleared: StorageDomain["id"][];
  failed: StorageClearFailure[];
  skipped: StorageClearSkip[];
}

export class StorageClearError extends Error {
  constructor(readonly result: StorageClearResult) {
    const details = [
      ...result.failed.map(
        ({ id, error }) => `Failed to clear storage domain "${id}": ${error}`,
      ),
      ...result.skipped.map(
        ({ id, reason }) => `Skipped storage domain "${id}": ${reason}`,
      ),
    ];
    super(details.join("; "));
    this.name = "StorageClearError";
  }
}

function jsonEstimate(value: unknown, items: number): StorageEstimate {
  return {
    bytes: new TextEncoder().encode(JSON.stringify(value)).byteLength,
    items,
  };
}

async function clearPersistedStore(
  clearStorage: () => void | Promise<void>,
): Promise<void> {
  await Promise.resolve(clearStorage());
}

export const STORAGE_DOMAINS: readonly StorageDomain[] = [
  {
    id: "settings",
    estimate: async () => jsonEstimate(useSettingsStore.getState(), 1),
    clear: async () => {
      await clearPersistedStore(() => useSettingsStore.persist.clearStorage());
      useSettingsStore.getState().resetAll();
      clearPermissionActivity();
    },
    export: async () =>
      redactStorageExport({
        ai: useSettingsStore.getState().ai,
        system: useSettingsStore.getState().system,
      }),
  },
  {
    id: "conversations",
    estimate: async () => {
      const state = useConversationStore.getState();
      return jsonEstimate(
        state.conversations,
        Object.keys(state.conversations).length,
      );
    },
    clear: async () => {
      await clearPersistedStore(() =>
        useConversationStore.persist.clearStorage(),
      );
      useConversationStore.setState({ conversations: {}, activeId: null });
    },
    export: async () =>
      redactStorageExport(useConversationStore.getState().conversations),
  },
  {
    id: "snapshots",
    estimate: async () => {
      const snapshots = useSnapshotStore.getState().snapshots;
      return jsonEstimate(
        snapshots,
        Object.values(snapshots).reduce((sum, chain) => sum + chain.length, 0),
      );
    },
    clear: async () => {
      await clearPersistedStore(() => useSnapshotStore.persist.clearStorage());
      useSnapshotStore.setState({ snapshots: {} });
    },
    export: async () =>
      redactStorageExport(useSnapshotStore.getState().snapshots),
  },
  {
    id: "memories",
    estimate: async () => {
      const memories = useMemoryStore.getState().memories;
      return jsonEstimate(memories, memories.length);
    },
    clear: async () => {
      await clearPersistedStore(() => useMemoryStore.persist.clearStorage());
      useMemoryStore.setState({ memories: [] });
    },
    export: async () => redactStorageExport(useMemoryStore.getState().memories),
  },
  {
    id: "attachments",
    estimate: async () => {
      const { count, bytes } = await estimateAttachmentStorage();
      return { items: count, bytes };
    },
    clear: clearAttachmentStorage,
    export: async () => ({
      note: "Attachment blobs are intentionally excluded from generic export.",
      ...(await estimateAttachmentStorage()),
    }),
  },
  {
    id: "projectAssets",
    estimate: async () => {
      const { count, bytes, invalid } = await estimateProjectAssetStorage();
      return {
        items: count,
        bytes,
        ...(invalid > 0
          ? { error: `${invalid} stored project image value(s) are invalid.` }
          : {}),
      };
    },
    clear: clearProjectAssetStorage,
    export: async () => ({
      note: "Project asset blobs are exported with their projects, not generic storage metadata.",
      ...(await estimateProjectAssetStorage()),
    }),
  },
  {
    id: "projectArchives",
    estimate: estimateProjectArchiveStorage,
    clear: async () => {
      await clearProjectArchiveStorage();
      await clearPersistedStore(() =>
        useProjectArchiveStore.persist.clearStorage(),
      );
    },
    export: async () => ({
      note: "Project ZIP files are downloaded from their checkpoints; generic exports contain metadata only.",
      records: useProjectArchiveStore.getState().records,
      cleanup: useProjectArchiveStore.getState().cleanup,
    }),
  },
] as const;

export async function estimateStorageDomains(): Promise<
  Record<StorageDomain["id"], StorageEstimate>
> {
  return Object.fromEntries(
    await Promise.all(
      STORAGE_DOMAINS.map(async (domain) => {
        try {
          return [domain.id, await domain.estimate()] as const;
        } catch (error) {
          return [
            domain.id,
            {
              items: 0,
              bytes: 0,
              error: error instanceof Error ? error.message : String(error),
            },
          ] as const;
        }
      }),
    ),
  ) as Record<StorageDomain["id"], StorageEstimate>;
}

export async function clearAllStorageDomains(): Promise<string[]> {
  return withProjectAssetOwnershipLock(async () => {
    const result: StorageClearResult = {
      cleared: [],
      failed: [],
      skipped: [],
    };
    const failed = new Set<StorageDomain["id"]>();
    for (const domain of STORAGE_DOMAINS) {
      const requiredOwners =
        domain.id === "attachments"
          ? (["conversations"] as const)
          : domain.id === "projectAssets"
            ? (["conversations", "snapshots"] as const)
            : domain.id === "projectArchives"
              ? (["conversations", "snapshots"] as const)
              : ([] as const);
      const unavailableOwners = requiredOwners.filter((id) => failed.has(id));
      if (unavailableOwners.length > 0) {
        result.skipped.push({
          id: domain.id,
          reason: `owner domain(s) did not clear: ${unavailableOwners.join(", ")}`,
        });
        continue;
      }
      try {
        await domain.clear();
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        failed.add(domain.id);
        result.failed.push({ id: domain.id, error: detail });
        continue;
      }
      result.cleared.push(domain.id);
    }
    if (result.failed.length > 0 || result.skipped.length > 0) {
      throw new StorageClearError(result);
    }
    return result.cleared;
  });
}
