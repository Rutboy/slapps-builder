import { chromium, expect } from "@playwright/test";
import { mkdir, readFile, appendFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { resolve } from "node:path";
import { createServer } from "vite";
import { localPorts } from "./local-ports.mjs";

const model = "gpt-6-luna";
const endpoint = "https://api.openai.com/v1";
const budget = 5;
const ceiling = 0.6; // Full context at the highest long-context cache rate plus capped output and regional premium.
const outputLimit = 8192;
const common =
  "Build a polished responsive HTML, CSS and vanilla JavaScript app with synthetic data. Use slapps sdk 0.1.0 through its exact managed HTML script path and await every storage operation. Show a short visible error if storage fails. Use the specified accessible labels.";
const prompts = {
  habits:
    common +
    " Build a habit tracker. Label the input 'Habit name', set the add button text to 'Add habit', and make the completion button 'Mark complete'. Keep the habit and its completion across reloads.",
  subscriptions:
    common +
    " Build a subscription tracker. Label inputs 'Subscription name' and 'Monthly cost'. Provide 'Add subscription', 'Edit subscription', and 'Save subscription' buttons. Show the total monthly costs in an output with data-testid='monthly-total'. Persist edits across runs.",
  game:
    common +
    " Build a Canvas target game with an animation loop and keyboard-accessible controls labeled 'Start round', 'Hit target', and 'Finish round'. Display the best score in data-testid='best'. Two presses of 'Hit target' in a new round should score two points. Persist the best score across runs.",
  update:
    "Add a 'Show completed only' checkbox to the existing habit tracker. Keep the existing storage keys and value structure, as well as the existing input and buttons. A habit already marked complete must still appear after this change and a reload.",
  repair:
    "The active app is a habit tracker and its managed storage recently stopped working. Inspect the files and fix the SDK integration. Preserve all storage keys, existing habits, accessible labels and behaviors. Verify that 'Habit name', 'Add habit', and 'Mark complete' still work with managed storage after a reload.",
};

if (process.argv.includes("--prompts")) {
  console.log(JSON.stringify(prompts, null, 2));
  process.exit(0);
}

const key = process.env.OPENAI_API_KEY?.trim();
const { builderPort, runtimePort } = localPorts();
const origin = "http://localhost:" + builderPort;
const runtime = "http://127.0.0.1:" + runtimePort;
const directory = resolve("tmp/stage-04-benchmark");
const ledger = resolve(directory, "ledger.jsonl");
const recheck = process.argv.includes("--recheck");
const only = process.argv
  .find((argument) => argument.startsWith("--only="))
  ?.slice(7);
if (only && (!recheck || !["habits", "subscriptions", "game"].includes(only))) {
  throw new Error(
    "Use --only with --recheck for one of the three initial scenarios.",
  );
}
if (!key && !only)
  throw new Error("OpenAI API key is unavailable in local configuration.");
const prior = recheck
  ? JSON.parse(await readFile(resolve(directory, "results.json"), "utf8"))
  : undefined;
await mkdir(directory, { recursive: true });
const oldLedger = await readFile(ledger, "utf8").catch((error) => {
  if (error.code === "ENOENT") return "";
  throw error;
});
let reserved = 0;
for (const line of oldLedger.trim().split("\n").filter(Boolean))
  reserved += JSON.parse(line).balanceDelta ?? 0;
const network = globalThis.fetch;
if (!only) {
  const probe = await network(endpoint + "/models/" + model, {
    headers: { Authorization: "Bearer " + key },
    signal: AbortSignal.timeout(15_000),
  });
  if (!probe.ok)
    throw new Error("Model availability probe returned HTTP " + probe.status);
}

let active = "";
let calls = [];
async function record(entry) {
  await appendFile(ledger, JSON.stringify(entry) + "\n");
}
function usageOf(usage) {
  return {
    input: usage.input_tokens,
    output: usage.output_tokens,
    cached: usage.input_tokens_details?.cached_tokens ?? 0,
    reasoning: usage.output_tokens_details?.reasoning_tokens ?? 0,
    cacheWrites: usage.input_tokens_details?.cache_write_tokens,
  };
}

globalThis.fetch = async (input, init) => {
  if (only)
    throw new Error("A single-scenario recheck does not call the model.");
  const url = typeof input === "string" ? input : input.url;
  if (url !== endpoint + "/responses") {
    throw new Error(
      "Benchmark model transport only permits the OpenAI Responses endpoint.",
    );
  }
  const body = JSON.parse(init.body);
  if (
    body.model !== model ||
    body.previous_response_id ||
    body.tools?.some(({ type }) => type !== "function")
  ) {
    throw new Error(
      "Unexpected model, server-side tool, or conversation reference.",
    );
  }
  if (reserved + ceiling > budget) {
    throw Object.assign(new Error("Benchmark budget exhausted."), {
      isRetryable: false,
    });
  }
  const call = {
    id: crypto.randomUUID(),
    scenario: active,
    status: "unknown",
    usage: "unknown",
    estimatedDollars: null,
  };
  calls.push(call);
  reserved += ceiling;
  await record({ event: "reserved", ...call, balanceDelta: ceiling });
  body.store = false;
  body.service_tier = "default";
  body.reasoning = { effort: "low" };
  body.max_output_tokens = Math.min(
    outputLimit,
    body.max_output_tokens ?? outputLimit,
  );
  const response = await network(input, {
    ...init,
    body: JSON.stringify(body),
  });
  call.status = response.status;
  await record({
    event: "http",
    id: call.id,
    scenario: call.scenario,
    status: call.status,
  });
  if (!response.ok || !response.body) return response;

  const decoder = new TextDecoder();
  let buffer = "";
  return new Response(
    response.body.pipeThrough(
      new TransformStream({
        async transform(chunk, controller) {
          buffer += decoder.decode(chunk, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop();
          for (const line of lines) {
            if (!line.startsWith("data: ") || call.usage !== "unknown")
              continue;
            let result;
            try {
              result = JSON.parse(line.slice(6)).response;
            } catch {
              continue;
            }
            if (!result?.usage) continue;
            const usage = usageOf(result.usage);
            if (!Number.isFinite(usage.input) || !Number.isFinite(usage.output))
              continue;
            call.usage = usage;
            call.finish = result.status;
            const long = usage.input > 272_000;
            const writes = usage.cacheWrites ?? 0;
            call.estimatedDollars =
              (((usage.input - usage.cached - writes) * 0.1 +
                usage.cached * 0.01 +
                writes * 0.25) *
                (long ? 2 : 1)) /
                1e6 +
              (usage.output * (long ? 0.75 : 0.5)) / 1e6;
            // Treat all input as the highest priced cache write, including a regional premium.
            const observedCeiling =
              (usage.input * 0.55 + usage.output * 0.825) / 1e6;
            const balanceDelta = observedCeiling - ceiling;
            await record({ event: "settled", ...call, balanceDelta });
            reserved += balanceDelta;
          }
          controller.enqueue(chunk);
        },
      }),
    ),
    { status: response.status, headers: response.headers },
  );
};

const child = spawn(process.execPath, ["scripts/serve.mjs"], {
  stdio: "ignore",
  env: {
    ...process.env,
    OPENAI_API_KEY: "",
    SLAPPS_STORAGE_DIR: resolve(directory, "data"),
  },
  windowsHide: true,
});
const stopped = once(child, "exit");
let vite;
let browser;
let page;
const resultFile = resolve(
  directory,
  recheck ? "results-recheck.json" : "results.json",
);
const results = only
  ? JSON.parse(await readFile(resultFile, "utf8")).results
  : [];
const frame = () => page.frameLocator('iframe[title="Static preview"]');
async function storage(method, key) {
  return frame()
    .locator("body")
    .evaluate(
      async (_element, options) => {
        const { slapps } = globalThis;
        if (options.method === "info") return slapps.runtime.getInfo();
        if (options.method === "keys") return slapps.storage.keys();
        return slapps.storage.get(options.key);
      },
      { method, key },
    );
}
async function install(files, name = "") {
  await page.evaluate(
    async ({ files, name }) => {
      const { useConversationStore } =
        await import("/src/store/conversation.ts");
      const state = useConversationStore.getState();
      if (name) state.renameConversation(state.createConversation(), name);
      useConversationStore.getState().replaceProject({ files });
    },
    { files, name },
  );
  await waitReady();
}

async function newHabit() {
  await frame().getByLabel("Habit name", { exact: true }).fill("Read 10 pages");
  await frame().getByRole("button", { name: "Add habit", exact: true }).click();
  const complete = frame()
    .getByRole("button", { name: /^Mark complete(?:$|: Read 10 pages)/ })
    .first();
  await complete.click();
  await expect(complete).toHaveAttribute("aria-pressed", "true");
  await expect(
    frame().getByText("Read 10 pages", { exact: false }).first(),
  ).toBeVisible();
}

async function waitReady() {
  const library = page.getByRole("heading", { name: "My apps", exact: true });
  if (await library.isVisible()) {
    const id = await page.evaluate(async () => {
      const { useConversationStore } =
        await import("/src/store/conversation.ts");
      return useConversationStore.getState().activeId;
    });
    await page
      .locator(`[data-project-id="${id}"]`)
      .getByRole("button", { name: "Edit", exact: true })
      .click();
  }
  await expect(page.getByText("App data", { exact: true })).toBeVisible({
    timeout: 8000,
  });
  await expect
    .poll(async () => (await storage("info").catch(() => undefined))?.state, {
      timeout: 8000,
    })
    .toBe("ready");
}

async function verifyPersistence() {
  const before = await storage("keys");
  if (!before.length) throw new Error("Expected persisted records.");
  const values = await Promise.all(before.map((key) => storage("get", key)));
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "My apps", exact: true }),
  ).toBeVisible();
  await waitReady();
  expect(await storage("keys")).toEqual(before);
  expect(await Promise.all(before.map((key) => storage("get", key)))).toEqual(
    values,
  );
  await page.getByText("App data", { exact: true }).click();
  await page.getByText("Diagnostics · experimental", { exact: true }).click();
  await page.getByLabel("Storage profile").selectOption("B");
  await waitReady();
  expect(
    await Promise.all(before.map((key) => storage("get", key))),
  ).not.toEqual(values);
  await page.getByLabel("Storage profile").selectOption("A");
  await waitReady();
  expect(await Promise.all(before.map((key) => storage("get", key)))).toEqual(
    values,
  );
  return { before, values };
}

try {
  await expect
    .poll(
      async () => {
        if (child.exitCode !== null) throw new Error("Builder process exited.");
        return (await network(origin).catch(() => undefined))?.ok;
      },
      { timeout: 15000 },
    )
    .toBe(true);
  vite = await createServer({
    configFile: false,
    envDir: false,
    resolve: { alias: { "@": resolve("src") } },
    server: { middlewareMode: true, ws: false },
  });
  const { WebAppGenerator } = await vite.ssrLoadModule(
    "/src/lib/ai/generator.ts",
  );
  const { staticStarterFiles } = await vite.ssrLoadModule(
    "/src/lib/static-profile.ts",
  );
  browser = await chromium.launch({
    channel: "msedge",
    args: ["--disable-background-networking"],
  });
  page = await browser.newPage({
    viewport: { width: 1200, height: 900 },
    locale: "en-US",
  });
  page.setDefaultTimeout(4500);
  let externalRequests = 0;
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if ([origin, runtime].includes(url.origin)) return route.continue();
    externalRequests++;
    return route.abort();
  });
  await page.goto(origin);
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const { useConversationStore } =
          await import("/src/store/conversation.ts");
        const state = useConversationStore.getState();
        return state._hasHydrated;
      }),
    )
    .toBe(true);

  const generators = new Map();
  function makeGenerator(initialFiles, counters) {
    return new WebAppGenerator(
      {
        apiType: "openai",
        apiBaseUrl: endpoint,
        apiKey: key,
        model,
        initialFiles,
        maxIterations: 20,
        maxRetries: 1,
        thinking: false,
        verifyFiles: async (files, signal) => {
          const response = await network(runtime + "/snapshots", {
            method: "POST",
            headers: { Origin: origin, "Content-Type": "application/json" },
            body: JSON.stringify({
              viewer: crypto.randomUUID(),
              verify: true,
              files,
            }),
            signal,
          });
          return response.ok || response.status === 422
            ? (await response.json()).findings
            : null;
        },
      },
      {
        onToolResult: () => {
          counters.tools++;
        },
        onRetry: () => {
          counters.retries++;
        },
      },
    );
  }

  let habitState;
  for (const scenario of [
    "habits",
    "subscriptions",
    "game",
    "update",
    "repair",
  ]) {
    if (only && scenario !== only) continue;
    active = scenario;
    calls = [];
    const counters = { tools: 0, retries: 0 };
    const externalStart = externalRequests;
    const start = performance.now();
    const reused = scenario === "update" || scenario === "repair";
    const recorded =
      !reused &&
      prior?.results.find(
        (entry) => entry.scenario === scenario && entry.modelCalls,
      );
    let generator;
    const result = {
      scenario,
      model,
      provider: "OpenAI Responses",
      sdk: "0.1.0",
      checks: {},
    };
    try {
      if (reused) {
        if (!habitState)
          throw new Error("Initial habits scenario is required.");
        const { id } = habitState;
        await page.evaluate(async (id) => {
          const { useConversationStore } =
            await import("/src/store/conversation.ts");
          useConversationStore.getState().switchConversation(id);
        }, id);
        await waitReady();
        const files = generators.get("habits").getFiles();
        if (scenario === "repair") {
          const broken = Object.fromEntries(
            Object.entries(files).map(([name, text]) => [
              name,
              text.replaceAll(
                "vendor/slapps-sdk/0.1.0/slapps.js",
                "vendor/slapps-sdk/latest/slapps.js",
              ),
            ]),
          );
          if (JSON.stringify(broken) === JSON.stringify(files))
            throw new Error(
              "Could not introduce the deliberate SDK regression.",
            );
          generator = makeGenerator(broken, counters);
        } else generator = makeGenerator(files, counters);
      } else if (recorded) {
        const files = JSON.parse(
          await readFile(resolve(directory, scenario + ".files.json"), "utf8"),
        );
        generator = makeGenerator(files, counters);
      } else {
        generator = makeGenerator(staticStarterFiles, counters);
      }

      if (recorded) {
        result.generation = recorded.generation;
      } else {
        const generation = await generator.generate(prompts[scenario]);
        result.generation = {
          termination: generation.termination,
          usage: generator.getLastUsage(),
        };
      }
      const files = generator.getFiles();
      await writeFile(
        resolve(directory, scenario + ".files.json"),
        JSON.stringify(files, null, 2),
      );
      await install(files, reused ? "" : "Benchmark " + scenario);
      result.checks.sdk = (await storage("info")).sdkVersion === "0.1.0";
      if (scenario === "habits") {
        await newHabit();
      } else if (scenario === "subscriptions") {
        const addition = frame().getByRole("button", {
          name: "Add subscription",
          exact: true,
        });
        const field = frame().getByLabel("Subscription name", { exact: true });
        const total = frame().getByTestId("monthly-total");
        await expect(total).toHaveText(/\d/);
        const beforeTotal = Number(
          (await total.innerText()).replace(/[^\d.]/g, ""),
        );
        if (!(await field.isVisible())) await addition.first().click();
        await frame()
          .getByLabel("Subscription name", { exact: true })
          .fill("Cloud notes");
        await frame()
          .getByLabel(/^Monthly cost/)
          .fill("12.50");
        await addition.last().click();
        const namedEdit = frame().getByRole("button", {
          name: "Edit subscription: Cloud notes",
        });
        const unnamedEdit = frame().getByRole("button", {
          name: "Edit subscription",
          exact: true,
        });
        await namedEdit.or(unnamedEdit).last().click();
        await frame()
          .getByLabel(/^Monthly cost/)
          .fill("15.00");
        await frame()
          .getByRole("button", { name: "Save subscription", exact: true })
          .click();
        await expect(total).toContainText((beforeTotal + 15).toFixed(2));
      } else if (scenario === "game") {
        await expect(frame().locator("canvas")).toBeVisible();
        await frame()
          .getByRole("button", { name: "Start round", exact: true })
          .click();
        const hit = frame().getByRole("button", {
          name: "Hit target",
          exact: true,
        });
        await hit.click();
        await hit.click();
        await frame()
          .getByRole("button", { name: "Finish round", exact: true })
          .click();
        await expect(frame().getByTestId("best")).toContainText("2");
      } else {
        expect(await storage("keys")).toEqual(habitState.before);
        expect(
          await Promise.all(
            habitState.before.map((key) => storage("get", key)),
          ),
        ).toEqual(habitState.values);
        await expect(
          frame().getByText("Read 10 pages", { exact: false }).first(),
        ).toBeVisible();
        if (scenario === "update")
          await frame()
            .getByRole("checkbox", { name: "Show completed only" })
            .check();
        result.checks.priorData = true;
      }
      const saved = await verifyPersistence();
      result.checks.reloadAndProfiles = true;
      const iframe = page.locator('iframe[title="Static preview"]');
      await iframe.evaluate((element) => {
        element.style.maxWidth = "390px";
      });
      result.checks.mobileFits = await frame()
        .locator("html")
        .evaluate((html) => html.scrollWidth <= html.clientWidth);
      await iframe.evaluate((element) => {
        element.style.maxWidth = "";
      });
      if (scenario === "habits") {
        const id = await page.evaluate(async () => {
          const { useConversationStore } =
            await import("/src/store/conversation.ts");
          return useConversationStore.getState().activeId;
        });
        habitState = { ...saved, id };
      }
      if (scenario === "habits" || scenario === "update")
        generators.set("habits", generator);
      result.checks.functional = true;
    } catch (error) {
      result.checks.functional = false;
      result.failure = error.message
        .replaceAll(key || "[missing local key]", "[REDACTED]")
        .split("\n")
        .slice(0, 7)
        .join("\n");
    }
    const usage = generator?.getLastUsage();
    Object.assign(result, {
      generationAndChecksMs:
        recorded?.durationMs ?? Math.round(performance.now() - start),
      ...(recorded && { recheckMs: Math.round(performance.now() - start) }),
      tools: recorded?.tools ?? counters.tools,
      retries: recorded?.retries ?? counters.retries,
      modelCalls: recorded?.modelCalls ?? calls.length,
      repairs: recorded?.repairs ?? usage?.repairs ?? 0,
      calls: recorded?.calls ?? calls,
      externalRequests: externalRequests - externalStart,
    });
    if (only) {
      const index = results.findIndex((entry) => entry.scenario === scenario);
      if (index >= 0) results[index] = result;
      else results.push(result);
    } else results.push(result);
    await writeFile(
      resultFile,
      JSON.stringify(
        {
          model,
          browser: browser.version(),
          budget,
          reserved,
          results,
        },
        null,
        2,
      ),
    );
    console.log(
      JSON.stringify({
        scenario,
        checks: result.checks,
        failure: result.failure,
        modelCalls: result.modelCalls,
        reserved,
      }),
    );
  }
} finally {
  globalThis.fetch = network;
  await browser?.close();
  await vite?.close();
  if (child.exitCode === null) child.kill();
  await stopped.catch(() => undefined);
}
