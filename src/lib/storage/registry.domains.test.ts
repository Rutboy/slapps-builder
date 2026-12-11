// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  STORAGE_DOMAINS,
  StorageClearError,
  clearAllStorageDomains,
} from "./registry";

function stubDomainClears() {
  return Object.fromEntries(
    STORAGE_DOMAINS.map((domain) => [
      domain.id,
      vi.spyOn(domain, "clear").mockResolvedValue(),
    ]),
  ) as Record<
    (typeof STORAGE_DOMAINS)[number]["id"],
    ReturnType<typeof vi.spyOn>
  >;
}

describe("storage domain registry", () => {
  afterEach(() => vi.restoreAllMocks());

  it("continues independent domains and reports structured partial clearing", async () => {
    const clears = stubDomainClears();
    clears.settings.mockRejectedValue(new Error("quota failure"));

    const error = await clearAllStorageDomains().catch((cause) => cause);

    expect(error).toBeInstanceOf(StorageClearError);
    expect((error as StorageClearError).result).toEqual({
      cleared: STORAGE_DOMAINS.map((domain) => domain.id).filter(
        (id) => id !== "settings",
      ),
      failed: [{ id: "settings", error: "quota failure" }],
      skipped: [],
    });
    expect(clears.projectAssets).toHaveBeenCalledOnce();
  });

  it("preserves dependent Blob domains when an owner domain fails", async () => {
    const clears = stubDomainClears();
    clears.conversations.mockRejectedValue(new Error("IndexedDB blocked"));

    const error = await clearAllStorageDomains().catch((cause) => cause);

    expect(error).toBeInstanceOf(StorageClearError);
    expect((error as StorageClearError).result.failed).toEqual([
      { id: "conversations", error: "IndexedDB blocked" },
    ]);
    expect((error as StorageClearError).result.skipped).toEqual([
      {
        id: "attachments",
        reason: "owner domain(s) did not clear: conversations",
      },
      {
        id: "projectAssets",
        reason: "owner domain(s) did not clear: conversations",
      },
      {
        id: "projectArchives",
        reason: "owner domain(s) did not clear: conversations",
      },
    ]);
    expect(clears.snapshots).toHaveBeenCalledOnce();
    expect(clears.attachments).not.toHaveBeenCalled();
    expect(clears.projectAssets).not.toHaveBeenCalled();
    expect(clears.projectArchives).not.toHaveBeenCalled();
  });
});
