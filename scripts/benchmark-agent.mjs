import { mkdir, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { resolve } from "node:path";
import { createServer } from "vite";

const model = "gpt-6-luna";
const endpoint = "https://api.openai.com/v1";
const outputLimit = 8192;
const contextWindow = 1_050_000;
const key = process.env.OPENAI_API_KEY?.trim();
const [variant, selection = "all", label = variant] = process.argv.slice(2);
if (!["baseline", "current", "probe"].includes(variant) || !key) {
  console.error(
    "Supply OPENAI_API_KEY locally and choose probe, baseline or current.",
  );
  process.exit(1);
}
if (!/^[a-z0-9-]+$/.test(label)) throw new Error("Invalid benchmark label.");

const network = globalThis.fetch;
const modelResponse = await network(endpoint + "/models", {
  headers: { Authorization: "Bearer " + key, Origin: "http://localhost:53193" },
  signal: AbortSignal.timeout(15_000),
});
const data = await modelResponse.json();
const probe = {
  status: modelResponse.status,
  modelCount: data.data?.length ?? 0,
  modelAvailable: data.data?.some(({ id }) => id === model) ?? false,
  allowOrigin: modelResponse.headers.get("access-control-allow-origin"),
  errorCode: data.error?.code ?? data.error?.type,
};
console.log(JSON.stringify(probe));
if (!probe.modelAvailable) process.exit(2);
if (variant === "probe") process.exit(0);

const { benchmarkCases, openBenchmarkBrowser } =
  await import("./benchmark-browser.mjs");
const root = resolve(variant === "baseline" ? "tmp/stage-03-baseline" : ".");
const output = resolve("tmp/stage-03-results", model, label);
await mkdir(output, { recursive: true });
const suite = benchmarkCases.filter(
  ({ id }) => selection === "all" || selection === id,
);
if (!suite.length) throw new Error("Unknown benchmark case.");
const attempts = [];
const reports = [];
let reservedDollars = 0;
const maxDollars = 1.25;

// One wire policy applies to both checkouts. Reserve a ceiling before each
// request using the full context window and the more expensive input tariff.
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input.url;
  if (url !== endpoint + "/responses") {
    throw new Error("Benchmark permits only the OpenAI Responses endpoint.");
  }
  const body = JSON.parse(init.body);
  if (body.model !== model || body.previous_response_id) {
    throw new Error("Unexpected benchmark model or conversation state.");
  }
  body.max_output_tokens = Math.min(
    outputLimit,
    body.max_output_tokens ?? outputLimit,
  );
  body.reasoning = { effort: "low" };
  body.store = false;
  body.service_tier = "default";
  const ceiling = (contextWindow * 0.25 + outputLimit * 0.75) / 1_000_000;
  if (reservedDollars + ceiling > maxDollars) {
    throw Object.assign(new Error("Benchmark spending ceiling reached."), {
      isRetryable: false,
    });
  }
  reservedDollars += ceiling;
  const attempt = { status: "unknown", usage: "unknown", finish: "unknown" };
  attempts.push(attempt);
  const response = await network(input, {
    ...init,
    body: JSON.stringify(body),
  });
  attempt.status = response.status;
  if (!response.ok || !response.body) {
    reservedDollars -= ceiling;
    return response;
  }
  let buffer = "";
  const decoder = new TextDecoder();
  function record(event) {
    const result = event.response;
    if (!result?.usage || attempt.usage !== "unknown") return;
    const usage = result.usage;
    attempt.usage = {
      input: usage.input_tokens ?? "unknown",
      output: usage.output_tokens ?? "unknown",
      cached: usage.input_tokens_details?.cached_tokens ?? "unknown",
      reasoning: usage.output_tokens_details?.reasoning_tokens ?? "unknown",
    };
    attempt.finish =
      result.incomplete_details?.reason ?? result.status ?? "unknown";
    if (
      Number.isFinite(usage.input_tokens) &&
      Number.isFinite(usage.output_tokens)
    ) {
      const cached = usage.input_tokens_details?.cached_tokens ?? 0;
      const writes = usage.input_tokens_details?.cache_write_tokens ?? 0;
      const longContext = usage.input_tokens > 272_000;
      const cost =
        (((usage.input_tokens - cached - writes) * 0.1 +
          cached * 0.01 +
          writes * 0.125) *
          (longContext ? 2 : 1) +
          usage.output_tokens * (longContext ? 0.75 : 0.5)) /
        1_000_000;
      attempt.estimatedDollars = cost;
      const observedCeiling =
        (usage.input_tokens * 0.25 + usage.output_tokens * 0.75) / 1_000_000;
      reservedDollars += observedCeiling - ceiling;
    }
  }
  return new Response(
    response.body.pipeThrough(
      new TransformStream({
        transform(chunk, controller) {
          buffer += decoder.decode(chunk, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop();
          for (const line of lines) {
            if (!line.startsWith("data: ") || line.trim() === "data: [DONE]")
              continue;
            try {
              record(JSON.parse(line.slice(6)));
            } catch {
              // SDK handles malformed provider events.
            }
          }
          controller.enqueue(chunk);
        },
      }),
    ),
    { status: response.status, headers: response.headers },
  );
};

const vite = await createServer({
  root,
  configFile: false,
  envDir: false,
  resolve: { alias: { "@": resolve(root, "src") } },
  server: { middlewareMode: true, ws: false },
});
let browser;
try {
  const { WebAppGenerator } = await vite.ssrLoadModule(
    "/src/lib/ai/generator.ts",
  );
  const { staticStarterFiles } = await vite.ssrLoadModule(
    "/src/lib/static-profile.ts",
  );
  const { redactSensitiveText } = await vite.ssrLoadModule(
    "/src/lib/utils/message-security.ts",
  );
  browser = await openBenchmarkBrowser(root, network, output);
  async function runPrompt(generator, prompt, counters) {
    const old = { ...counters };
    const errorsStart = counters.errors.length;
    const start = attempts.length;
    const time = performance.now();
    const timer = setTimeout(() => generator.abort(), 300_000);
    try {
      const result = await generator.generate(prompt);
      return {
        state:
          result.termination ??
          (result.aborted
            ? "cancelled"
            : result.maxIterationsReached
              ? "limit"
              : "model-finished"),
        operation: generator.getLastUsage?.(),
      };
    } catch (error) {
      // Include only structured status. Provider errors can contain credentials.
      return {
        state: "error",
        status: error.statusCode ?? error.cause?.statusCode ?? "unknown",
      };
    } finally {
      clearTimeout(timer);
      reports.push({
        milliseconds: Math.round(performance.now() - time),
        modelCalls: attempts.length - start,
        tools: counters.tools - old.tools,
        toolErrors: counters.toolErrors - old.toolErrors,
        toolErrorSamples: counters.errors.slice(errorsStart),
        retries: counters.retries - old.retries,
        calls: attempts.slice(start),
      });
    }
  }

  for (const scenario of suite) {
    const counters = { tools: 0, toolErrors: 0, retries: 0, errors: [] };
    const generator = new WebAppGenerator(
      {
        apiType: "openai",
        apiBaseUrl: endpoint,
        apiKey: key,
        model,
        initialFiles: staticStarterFiles,
        maxIterations: 20,
        maxRetries: 2,
        thinking: false,
        ...(variant === "current" && { verifyFiles: browser.verify }),
      },
      {
        onToolResult: (name, _args, result, _id, output) => {
          counters.tools++;
          if (output?.isError) {
            counters.toolErrors++;
            if (counters.errors.length < 20) {
              const reason = redactSensitiveText(result).replaceAll(
                key,
                "[REDACTED]",
              );
              counters.errors.push({ name, reason: reason.slice(0, 240) });
            }
          }
        },
        onRetry: () => counters.retries++,
      },
    );
    const operations = [];
    for (const [index, prompt] of scenario.prompts.entries()) {
      const undo = generator.getFiles();
      if (scenario.id === "sequence" && index === 3) {
        generator.setFiles({
          ...undo,
          "style.css":
            (undo["style.css"] ?? "") + "\n/* manual synthetic edit */\n",
        });
      }
      const before = generator.getFiles();
      const result = await runPrompt(generator, prompt, counters);
      const files = generator.getFiles();
      const name = scenario.id + "-" + (index + 1);
      await writeFile(
        resolve(output, name + ".files.json"),
        JSON.stringify(files, null, 2),
      );
      const checks = await browser.check(
        name,
        files,
        scenario.check,
        index,
        before,
      );
      if (scenario.id === "sequence" && index === 3) {
        generator.setFiles(before);
        checks.rollbackFiles =
          JSON.stringify(generator.getFiles()) === JSON.stringify(before);
        const rollback = await browser.check(
          name + "-rollback",
          before,
          scenario.check,
          index - 1,
          before,
        );
        checks.rollbackBehavior = rollback.functional;
      }
      operations.push({ ...reports.at(-1), ...result, checks });
    }
    console.log(
      JSON.stringify({
        scenario: scenario.id,
        operations: operations.map(({ checks, state }) => ({ state, checks })),
      }),
    );
    await writeFile(
      resolve(output, scenario.id + ".json"),
      JSON.stringify(
        {
          variant,
          model,
          provider: "OpenAI Responses",
          outputLimit,
          reasoningEffort: "low",
          contextWindow,
          browser: browser.version,
          cpu: cpus()[0]?.model,
          maxDollars,
          reservedDollars,
          probe,
          prompts: scenario.prompts,
          operations,
        },
        null,
        2,
      ),
    );
  }
} finally {
  globalThis.fetch = network;
  await browser?.close();
  await vite.close();
}
