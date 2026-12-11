import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createServer } from "vite";
import { benchmarkCases, openBenchmarkBrowser } from "./benchmark-browser.mjs";
import { readRuntimeLibraryAssets } from "./runtime-library-assets.mjs";

const [label, selected = "all"] = process.argv.slice(2);
if (!/^[a-z0-9-]+$/.test(label ?? ""))
  throw new Error("Provide an existing benchmark label.");
const root = resolve(label === "baseline" ? "tmp/stage-03-baseline" : ".");
const output = resolve("tmp/stage-03-results/gpt-6-luna", label);
const network = globalThis.fetch;
const assets = await readRuntimeLibraryAssets();
const vite = await createServer({
  root,
  configFile: false,
  envDir: false,
  resolve: { alias: { "@": resolve(root, "src") } },
  server: { middlewareMode: true, ws: false },
});
let browser;
try {
  const { buildProjectZip } = await vite.ssrLoadModule(
    "/src/lib/project-assets/archive.ts",
  );
  browser = await openBenchmarkBrowser(root, network, output);
  globalThis.fetch = async (path) => {
    const bytes =
      typeof path === "string" &&
      path.startsWith("/") &&
      assets.get(path.slice(1));
    return bytes ? new Response(bytes) : new Response(null, { status: 404 });
  };
  const reports = {};
  for (const { id, prompts, check } of benchmarkCases) {
    if (selected !== "all" && selected !== id) continue;
    reports[id] = [];
    let before;
    for (let index = 0; index < prompts.length; index++) {
      const name = id + "-" + (index + 1);
      const files = JSON.parse(
        await readFile(resolve(output, name + ".files.json"), "utf8"),
      );
      if (id === "sequence" && index === 3) {
        before["style.css"] =
          (before["style.css"] ?? "") + "\n/* manual synthetic edit */\n";
      }
      const checks = await browser.check(name, files, check, index, before);
      let archive;
      try {
        archive = await browser.checkArchive(
          await buildProjectZip(files),
          check,
          index,
        );
      } catch {
        archive = { functional: false, exportFailed: true };
      }
      if (id === "sequence" && index === 3) {
        checks.rollbackBehavior = (
          await browser.check(
            name + "-rollback",
            before,
            check,
            index - 1,
            before,
          )
        ).functional;
      }
      reports[id].push({ ...checks, archive });
      before = files;
    }
    console.log(JSON.stringify({ scenario: id, checks: reports[id] }));
  }
  const suffix = selected === "all" ? "" : "-" + selected;
  await writeFile(
    resolve(output, "browser-replay" + suffix + ".json"),
    JSON.stringify(reports, null, 2),
  );
} finally {
  globalThis.fetch = network;
  await browser?.close();
  await vite.close();
}
