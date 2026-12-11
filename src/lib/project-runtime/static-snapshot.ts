import type { ProjectAssets, ProjectFiles } from "../../types";
import { blobToDataUrl, readProjectAssetBytes } from "../project-assets/core";
import { projectFilesForPreview } from "../utils/project-file-policy";
import { isStaticSource } from "../static-profile";

export type PublishedSnapshot = {
  id: string;
  url: string;
  proof?: string;
  localSdk?: boolean;
};

type SnapshotResult = {
  snapshot?: PublishedSnapshot;
  findings?: string[];
};

export async function publishStaticSnapshot(
  files: ProjectFiles,
  assets: ProjectAssets,
  viewer: string,
  signal: AbortSignal,
  verify = false,
): Promise<SnapshotResult> {
  const configuration = await fetch("/runtime-config.json", {
    signal,
    credentials: "same-origin",
  });
  if (!configuration.ok)
    throw new Error("Static Runtime configuration is unavailable.");
  const { port } = await configuration.json();
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid Static Runtime port.");
  const origin = "http://127.0.0.1:" + port;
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
  signal.throwIfAborted();
  const response = await fetch(origin + "/snapshots", {
    method: "POST",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      viewer,
      verify,
      files: Object.fromEntries([...projected, ...binary]),
    }),
    signal,
  });
  if (!response.ok && !(verify && response.status === 422))
    throw new Error(
      `Static runtime rejected the snapshot (${response.status}).`,
    );
  const { id, findings, proof, localSdk } = await response.json();
  signal.throwIfAborted();
  if (
    verify &&
    (!Array.isArray(findings) ||
      findings.length > 5 ||
      findings.some(
        (message) => typeof message !== "string" || message.length > 240,
      ))
  )
    throw new Error("Invalid static runtime verification response.");
  if (verify && response.status === 422 && findings.length) return { findings };
  if (
    typeof id !== "string" ||
    !/^[a-f0-9-]{36}$/.test(id) ||
    (proof !== undefined &&
      (typeof proof !== "string" || !/^[a-f0-9-]{36}$/.test(proof)))
  )
    throw new Error("Invalid static runtime response.");
  return {
    snapshot: {
      id,
      url: origin + "/snapshots/" + id + "/index.html",
      proof,
      localSdk: localSdk === true,
    },
    findings,
  };
}
