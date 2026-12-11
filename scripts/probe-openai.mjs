import { mkdir, writeFile } from "node:fs/promises";

const key = process.env.OPENAI_API_KEY?.trim();
if (!key) throw new Error("OPENAI_API_KEY is required locally.");

const endpoint = "https://api.openai.com/v1/responses";
const model = "gpt-6-luna";
const modelOptions = {
  model,
  store: false,
  service_tier: "default",
  max_output_tokens: 1024,
  reasoning: { effort: "low" },
};
const origin = "http://localhost:53193";

const preflight = await fetch(endpoint, {
  method: "OPTIONS",
  headers: {
    Origin: origin,
    "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "authorization,content-type",
  },
  signal: AbortSignal.timeout(15_000),
});

function request(body, signal = AbortSignal.timeout(25_000)) {
  return fetch(endpoint, {
    method: "POST",
    headers: {
      Origin: origin,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ...modelOptions, ...body }),
    signal,
  });
}

// Two synthetic requests with a combined worst-case ceiling below $0.53 at
// the model's standard tariff, even using its entire documented context.
const tool = {
  type: "function",
  name: "write_file",
  description: "Record a synthetic file without executing it.",
  strict: true,
  parameters: {
    type: "object",
    properties: { path: { type: "string" }, content: { type: "string" } },
    required: ["path", "content"],
    additionalProperties: false,
  },
};
const response = await request({
  input: "Call write_file once with path result.txt and content 42.",
  tools: [tool],
  tool_choice: { type: "function", name: tool.name },
});
const data = await response.json();
const call = data.output?.find(({ type }) => type === "function_call");
let argumentsValid = false;
if (call?.name === "write_file") {
  const args = JSON.parse(call.arguments);
  argumentsValid = args.path === "result.txt" && args.content === "42";
}

const controller = new AbortController();
let readBeforeAbort = false;
let cancellation = "unknown";
const stream = await request(
  {
    input: "Count from one to one hundred, spelling each number in English.",
    reasoning: { effort: "low", summary: "auto" },
    stream: true,
  },
  AbortSignal.any([controller.signal, AbortSignal.timeout(25_000)]),
);
if (stream.ok && stream.body) {
  const reader = stream.body.getReader();
  try {
    readBeforeAbort = !(await reader.read()).done;
    controller.abort();
    try {
      await reader.read();
    } catch (error) {
      cancellation = error.name;
    }
  } finally {
    reader.releaseLock();
  }
}
const report = {
  model,
  preflight: {
    status: preflight.status,
    origin: preflight.headers.get("access-control-allow-origin"),
    methods: preflight.headers.get("access-control-allow-methods"),
  },
  nonstream: {
    status: response.status,
    finish: data.status ?? "unknown",
    argumentsValid,
    usage: data.usage ?? "unknown",
  },
  stream: {
    status: stream.status,
    origin: stream.headers.get("access-control-allow-origin"),
    readBeforeAbort,
    cancellation,
    usage: "unknown",
  },
};
await mkdir("tmp/stage-03-results", { recursive: true });
await writeFile(
  "tmp/stage-03-results/openai-capabilities.json",
  JSON.stringify(report, null, 2),
);
console.log(JSON.stringify(report));
