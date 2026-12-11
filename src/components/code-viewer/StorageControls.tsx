import { useState } from "react";
import type { StorageControls as Controls } from "../../lib/project-runtime/storage-bridge";
import { useResolvedLocale, useT } from "../../i18n";

export function StorageControls({ controls }: { controls: Controls }) {
  const { storage: labels } = useT();
  const locale = useResolvedLocale();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  async function run(action: "usage" | "export" | "clear") {
    setBusy(true);
    setConfirm(false);
    try {
      if (action === "export") {
        const records = await controls.export();
        const blob = new Blob(
          [JSON.stringify({ version: 1, records }, null, 2)],
          {
            type: "application/json",
          },
        );
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "slapps-storage.json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setMessage(labels.exported);
      } else {
        if (action === "clear") await controls.clear();
        const { bytes, keys, limit } = await controls.usage();
        setMessage(
          labels.usage
            .replace("{keys}", keys.toLocaleString(locale))
            .replace("{bytes}", bytes.toLocaleString(locale))
            .replace("{limit}", limit.toLocaleString(locale)),
        );
      }
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "STORAGE_UNAVAILABLE",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="shrink-0 border-b px-3 py-1 text-sm">
      <summary className="cursor-pointer">{labels.panel}</summary>
      <div className="flex flex-wrap items-center gap-3 py-2">
        <button
          type="button"
          className="underline"
          disabled={busy}
          onClick={() => void run("usage")}
        >
          {labels.showUsage}
        </button>
        <button
          type="button"
          className="underline"
          disabled={busy}
          onClick={() => void run("export")}
        >
          {labels.exportData}
        </button>
        {!confirm ? (
          <button
            type="button"
            className="text-destructive underline"
            disabled={busy}
            onClick={() => setConfirm(true)}
          >
            {labels.deleteData}
          </button>
        ) : (
          <span>
            {labels.confirm}{" "}
            <button
              type="button"
              className="text-destructive underline"
              onClick={() => void run("clear")}
            >
              {labels.confirmDeletion}
            </button>{" "}
            <button
              type="button"
              className="underline"
              onClick={() => setConfirm(false)}
            >
              {labels.cancel}
            </button>
          </span>
        )}
        {message && <span role="status">{message}</span>}
      </div>
    </details>
  );
}
