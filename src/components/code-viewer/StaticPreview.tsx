import { useEffect, useRef, useState } from "react";
import type { ProjectAssets, ProjectFiles } from "../../types";
import {
  blobToDataUrl,
  readProjectAssetBytes,
} from "../../lib/project-assets/core";
import { projectFilesForPreview } from "../../lib/utils/project-file-policy";
import {
  isStaticSource,
  staticProjectError,
  staticRuntimeOrigin,
} from "../../lib/static-profile";

const snapshotId = /^[a-f0-9-]{36}$/;

function StaticFrame({ id }: { id: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [errors, setErrors] = useState<string[]>([]);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (
        event.origin !== "null" ||
        event.source !== frame.current?.contentWindow
      )
        return;
      const { type, snapshot, message } = event.data ?? {};
      if (
        type !== "static-runtime-error" ||
        snapshot !== id ||
        typeof message !== "string" ||
        !message.length ||
        message.length > 500
      )
        return;
      setErrors((previous) =>
        previous.length >= 5 || previous.includes(message)
          ? previous
          : [...previous, message],
      );
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [id]);

  return (
    <>
      <iframe
        ref={frame}
        title="Static preview"
        className="min-h-0 w-full flex-1 border-0 bg-white"
        src={`${staticRuntimeOrigin}/snapshots/${id}/index.html`}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
      />
      {errors.length > 0 && (
        <div
          role="log"
          aria-label="JavaScript errors"
          className="max-h-28 overflow-auto border-t p-2 text-sm text-destructive"
        >
          {errors.map((error) => (
            <p key={error} className="break-all">
              {error}
            </p>
          ))}
        </div>
      )}
    </>
  );
}

export function StaticPreview({
  files,
  assets,
  revision,
}: {
  files: ProjectFiles;
  assets: ProjectAssets;
  revision: number;
}) {
  const unsupported = staticProjectError(files);
  const [viewer] = useState(() => crypto.randomUUID());
  const [id, setId] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (unsupported) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const projected = Object.entries(projectFilesForPreview(files)).filter(
          ([path]) => isStaticSource(path),
        );
        const binary = await Promise.all(
          Object.values(assets).map(async (asset) => {
            const bytes = await readProjectAssetBytes(asset);
            const data = await blobToDataUrl(
              new Blob([Uint8Array.from(bytes)], { type: asset.mimeType }),
              asset.mimeType,
            );
            return [
              asset.path,
              { base64: data.slice(data.indexOf(",") + 1) },
            ] as const;
          }),
        );
        const response = await fetch(`${staticRuntimeOrigin}/snapshots`, {
          method: "POST",
          credentials: "omit",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            viewer,
            files: Object.fromEntries([...projected, ...binary]),
          }),
          signal: controller.signal,
        });
        if (!response.ok)
          throw new Error(
            `Static runtime rejected the snapshot (${response.status}).`,
          );
        const { id } = await response.json();
        if (typeof id !== "string" || !snapshotId.test(id))
          throw new Error("Invalid static runtime response.");
        if (!controller.signal.aborted) {
          setError(undefined);
          setId(id);
        }
      } catch (reason) {
        if (!controller.signal.aborted) {
          setId(undefined);
          setError(reason instanceof Error ? reason.message : String(reason));
        }
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [files, assets, revision, unsupported, viewer]);

  const problem = unsupported ?? error;
  if (problem)
    return (
      <p role="alert" className="p-4 text-sm text-destructive">
        {problem}
      </p>
    );
  if (!id)
    return (
      <p role="status" className="p-4 text-sm">
        Preparing static preview…
      </p>
    );
  return <StaticFrame key={id} id={id} />;
}
