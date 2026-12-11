import { readFile } from "node:fs/promises";
import {
  assertLibraryBytes,
  libraries,
  libraryPath,
} from "../src/lib/library-registry.mjs";

export async function readRuntimeLibraryAssets(
  root = new URL("../public/", import.meta.url),
) {
  const resources = new Map();
  for (const library of libraries) {
    for (const file of [library.script, ...library.notices]) {
      const path = libraryPath(library, file);
      const bytes = await readFile(new URL(path, root));
      await assertLibraryBytes(path, bytes);
      resources.set(path, bytes);
    }
  }
  return resources;
}
