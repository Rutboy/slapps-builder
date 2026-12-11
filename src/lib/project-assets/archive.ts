import JSZip from "jszip";
import type { ProjectAssets, ProjectFiles } from "../../types";
import { readProjectAssetBytes } from "./core";
import {
  assertLibraryBytes,
  isManagedLibraryPath,
  projectLibraryFiles,
} from "../library-registry.mjs";

export async function buildProjectZip(
  files: ProjectFiles,
  assets: ProjectAssets = {},
): Promise<Blob> {
  const zip = new JSZip();
  for (const [path, content] of Object.entries(files)) {
    if (isManagedLibraryPath(path))
      throw new Error("Reserved vendor path: " + path);
    zip.file(path, content);
  }
  for (const asset of Object.values(assets)) {
    if (isManagedLibraryPath(asset.path))
      throw new Error("Reserved vendor path: " + asset.path);
    zip.file(asset.path, await readProjectAssetBytes(asset));
  }
  for (const file of projectLibraryFiles(files)) {
    const response = await fetch("/" + file.path, {
      credentials: "same-origin",
    });
    if (!response.ok)
      throw new Error("Managed library is unavailable: " + file.path);
    const bytes = await response.arrayBuffer();
    await assertLibraryBytes(file.path, bytes);
    zip.file(file.path, bytes);
  }
  return zip.generateAsync({ type: "blob" });
}
