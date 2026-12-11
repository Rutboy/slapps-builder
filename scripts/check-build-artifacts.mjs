import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { readRuntimeLibraryAssets } from "./runtime-library-assets.mjs";

const forbiddenPackages =
  /@codesandbox[+/](?:sandpack-react|sandpack-client|nodebox)|@tauri-apps[+/]|@modelcontextprotocol[+/]/i;
const forbiddenArtifact =
  /vendor-sandpack|codesandbox\.io|nodebox-runtime|__TAURI_INTERNALS__/i;
const dist =
  process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? "dist";
const requireMaps = process.argv.includes("--sourcemaps");
const managed = await readRuntimeLibraryAssets(
  pathToFileURL(resolve(dist) + sep),
);

for (const name of ["package.json", "pnpm-lock.yaml"]) {
  const contents = await readFile(name, "utf8");
  if (forbiddenPackages.test(contents))
    throw new Error("Removed dependency found in " + name);
}

const packages = await readdir("node_modules/.pnpm");
if (packages.some((name) => forbiddenPackages.test(name))) {
  throw new Error("Removed dependency found in the installed pnpm tree.");
}

let chunks = 0;
let maps = 0;
const names = new Set(await readdir(join(dist, "assets")));
for (const name of names) {
  if (!name.endsWith(".js") && !name.endsWith(".js.map")) continue;
  const contents = await readFile(join(dist, "assets", name), "utf8");
  if (
    forbiddenPackages.test(contents) ||
    forbiddenArtifact.test(name + contents)
  ) {
    throw new Error("Removed runtime found in " + name);
  }
  if (name.endsWith(".js.map")) maps++;
  else {
    chunks++;
    // Rolldown emits synthetic entry shims and runtime code without source modules.
    const synthetic =
      /^rolldown-runtime-/.test(name) ||
      (/^index-/.test(name) &&
        /^import(?:\{[\w$ ,]+\}from)?\s*["'][^"'\n]+["'];?(?:[\w$]+\(\);)?\s*$/.test(
          contents,
        ));
    if (requireMaps && !synthetic && !names.has(name + ".map")) {
      throw new Error("Missing source map for " + name);
    }
  }
}
if (chunks === 0 || (requireMaps && maps === 0)) {
  throw new Error(
    "The build is missing JavaScript chunks or requested source maps.",
  );
}
console.log(
  "Checked " +
    chunks +
    " JavaScript chunks, " +
    maps +
    " source maps and " +
    managed.size +
    " managed library files.",
);
