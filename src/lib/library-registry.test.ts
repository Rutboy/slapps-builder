import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import { afterEach, expect, it, vi } from "vitest";
import {
  assertLibraryBytes,
  libraries,
  libraryPath,
  libraryPrompt,
  projectLibraryFiles,
} from "./library-registry.mjs";
import { buildProjectZip } from "./project-assets/archive";
import { stageProjectFromZip } from "./utils/project-import";
import { fsDeleteFile, fsReadFiles, fsWriteFile } from "./tools/fs-tools";

const dayjs = libraries.find((library) => library.id === "dayjs")!;
const resource = libraryPath(dayjs);
const files = { "index.html": `<script src="./${resource}"></script>` };
const localAsset = (path: string) =>
  readFile(new URL("../../public/" + path, import.meta.url));

afterEach(() => vi.unstubAllGlobals());

it("includes the versioned SDK contract for persistent apps and edits to SDK projects", () => {
  const sdk = libraries.find((library) => library.id === "slapps-sdk")!;
  const sdkPath = libraryPath(sdk);
  expect(libraryPrompt("Change the heading", files)).not.toContain(sdkPath);
  expect(libraryPrompt("Save a personal best", files)).toContain(sdkPath);
  expect(
    libraryPrompt("Change the heading", {
      "index.html": `<script src="./${sdkPath}"></script>`,
    }),
  ).toContain("Keep existing keys and JSON shapes");
});

it("selects only the referenced versions and rejects unknown or root-absolute managed references", () => {
  expect(projectLibraryFiles(files).map(({ path }) => path)).toEqual([
    resource,
    libraryPath(dayjs, dayjs.notices[0]),
  ]);
  expect(
    projectLibraryFiles({
      "index.html": "",
      "docs/help.html": `<script src="../${resource}"></script>`,
    }),
  ).toHaveLength(2);
  for (const reference of [
    "./vendor/dayjs/latest/dayjs.min.js",
    "/" + resource,
    "./Vendor/" + resource.slice(7),
  ]) {
    expect(() =>
      projectLibraryFiles({
        "index.html": `<script src="${reference}"></script>`,
      }),
    ).toThrow(/managed library/);
  }
});

it("does not allow model writes, moves or deletes to replace managed files", () => {
  expect(fsWriteFile(resource, "tampered", files).result).toMatch(/^Error:/);
  expect(
    fsDeleteFile("vendor", { ...files, [resource]: "reserved" }).result,
  ).toMatch(/^Error:/);
});

it("verifies pinned bytes and imports exported libraries without copying them into project storage", async () => {
  for (const lib of libraries) {
    for (const file of [lib.script, ...lib.notices]) {
      const path = libraryPath(lib, file);
      await assertLibraryBytes(path, await localAsset(path));
    }
  }
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (path: string) =>
        new Response(Uint8Array.from(await localAsset(path.slice(1)))),
    ),
  );
  const blob = await buildProjectZip(files);
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  expect(zip.file(resource)).toBeTruthy();
  expect(zip.file(libraryPath(dayjs, dayjs.notices[0]))).toBeTruthy();
  expect(zip.file(libraryPath(libraries[0]))).toBeNull();
  const imported = await stageProjectFromZip(new File([blob], "example.zip"));
  expect(imported.files).toEqual(files);

  const asset = await localAsset(resource);
  asset[0] ^= 1;
  zip.file(resource, asset);
  const tampered = await zip.generateAsync({ type: "uint8array" });
  await expect(
    stageProjectFromZip(new File([Uint8Array.from(tampered)], "tampered.zip")),
  ).rejects.toThrow("checksum mismatch");
});

it("reads bounded line ranges without replacing source", () => {
  expect(
    fsReadFiles(
      ["app.js"],
      { "app.js": "one\ntwo\nthree\nfour" },
      { start: 2, end: 3 },
    ).result,
  ).toBe("=== app.js (lines 2–3 of 4) ===\ntwo\nthree");
});
