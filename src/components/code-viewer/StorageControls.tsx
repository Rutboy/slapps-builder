import { useState, type ReactNode } from "react";
import { ChevronRight, Database } from "lucide-react";
import { saveAs } from "file-saver";
import { requestConfirmation } from "../../lib/confirmation";
import type { StorageControls as Controls } from "../../lib/project-runtime/storage-bridge";
import { useResolvedLocale, useT } from "../../i18n";
import { Button } from "../ui/button";

export function StorageControls({
  session,
  usesStorage,
  onCleared,
  diagnostics,
}: {
  session?: { id: string; controls: Controls };
  usesStorage: boolean;
  onCleared: () => void;
  diagnostics?: ReactNode;
}) {
  const { storage: labels } = useT();
  return (
    <details className="group shrink-0 border-b bg-card text-sm">
      <summary className="flex min-h-9 w-fit cursor-pointer list-none items-center gap-2 rounded-md px-3 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <Database size={14} aria-hidden="true" />
        {labels.panel}
        <ChevronRight
          className="size-3 group-open:rotate-90"
          aria-hidden="true"
        />
      </summary>
      <div className="max-h-[45dvh] overflow-y-auto px-3 pb-3">
        <p className="max-w-prose text-sm text-muted-foreground">
          {usesStorage ? labels.persistent : labels.noStorage}
        </p>
        {session ? (
          <StorageActions
            key={session.id}
            controls={session.controls}
            onCleared={onCleared}
          />
        ) : (
          usesStorage && (
            <p role="status" className="mt-2 text-xs text-muted-foreground">
              {labels.notConnected}
            </p>
          )
        )}
        {diagnostics}
      </div>
    </details>
  );
}

function StorageActions({
  controls,
  onCleared,
}: {
  controls: Controls;
  onCleared: () => void;
}) {
  const { storage: labels, sessions } = useT();
  const locale = useResolvedLocale();
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  async function run(action: "usage" | "export" | "clear") {
    setBusy(true);
    setFailed(false);
    setMessage("");
    try {
      if (action === "export") {
        const records = await controls.export();
        saveAs(
          new Blob([JSON.stringify({ version: 1, records }, null, 2)], {
            type: "application/json",
          }),
          "slapps-storage.json",
        );
        setMessage(labels.exported);
      } else if (action === "clear") {
        await controls.clear();
        onCleared();
      } else {
        const { bytes, keys, limit } = await controls.usage();
        setMessage(
          labels.usage
            .replace("{keys}", keys.toLocaleString(locale))
            .replace("{bytes}", bytes.toLocaleString(locale))
            .replace("{limit}", limit.toLocaleString(locale)),
        );
      }
    } catch (error) {
      setFailed(true);
      const code = error instanceof Error ? error.message : "";
      setMessage(
        Object.hasOwn(labels.errors, code)
          ? labels.errors[code as keyof typeof labels.errors]
          : labels.errors.STORAGE_UNAVAILABLE,
      );
    } finally {
      setBusy(false);
    }
  }

  async function confirmClear() {
    if (
      await requestConfirmation({
        title: labels.deleteData,
        message: labels.confirm,
        confirmLabel: labels.confirmDeletion,
        cancelLabel: sessions.cancelEdit,
        destructive: true,
      })
    )
      void run("clear");
  }

  return (
    <>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => void run("usage")}
        >
          {labels.showUsage}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => void run("export")}
        >
          {labels.exportData}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="text-destructive"
          disabled={busy}
          onClick={() => void confirmClear()}
        >
          {labels.deleteData}
        </Button>
      </div>
      {message && (
        <p
          role={failed ? "alert" : "status"}
          className={
            failed
              ? "mt-2 text-xs text-destructive"
              : "mt-2 text-xs text-muted-foreground"
          }
        >
          {message}
        </p>
      )}
    </>
  );
}
