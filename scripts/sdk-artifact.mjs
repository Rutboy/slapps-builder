import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import {
  assertLibraryBytes,
  libraries,
  libraryPath,
} from "../src/lib/library-registry.mjs";

const sdk = libraries.find(({ id }) => id === "slapps-sdk");

export async function readDevelopmentSdk(directory) {
  const pkg = JSON.parse(
    await readFile(resolve(directory, "package.json"), "utf8"),
  );
  if (pkg.name !== sdk.id || pkg.version !== sdk.version) {
    throw new Error(
      "Local SDK package name and version must match the pinned registry release.",
    );
  }
  const bytes = await readFile(resolve(directory, "dist", sdk.script.name));
  const hashes = await readFile(
    resolve(directory, "dist", "SHA256SUMS"),
    "utf8",
  );
  const expected = hashes
    .split(/\r?\n/)
    .find((line) => line.endsWith("  " + sdk.script.name));
  const actual = createHash("sha256").update(bytes).digest("hex");
  if (expected !== actual + "  " + sdk.script.name)
    throw new Error("Local SDK browser checksum did not match.");
  return { path: libraryPath(sdk), bytes };
}

export async function checkPublishedSdk() {
  const { repository, commit } = sdk.source;
  if (
    !/^https:\/\/github\.com\/[\w-]+\/[\w-]+$/.test(repository) ||
    !/^[a-f0-9]{40}$/.test(commit)
  ) {
    throw new Error("Expected an immutable public SDK revision.");
  }
  const source =
    repository.replace("github.com", "raw.githubusercontent.com") +
    "/" +
    commit +
    "/";
  for (const [file, upstream] of [
    [sdk.script, "dist/" + sdk.script.name],
    [sdk.notices[0], "LICENSE"],
  ]) {
    const response = await fetch(source + upstream, {
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok)
      throw new Error("Public SDK source returned HTTP " + response.status);
    const path = libraryPath(sdk, file);
    await assertLibraryBytes(
      path,
      new Uint8Array(await response.arrayBuffer()),
    );
  }
  console.log(
    "Published SDK script and MIT license match the registry at " + commit,
  );
}
