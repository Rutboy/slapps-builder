import { afterEach, expect, it, vi } from "vitest";
import { generateText } from "ai";
import {
  buildProviderOptions,
  getProviderModel,
  providerOutputLimit,
} from "./provider";
import type { ApiType } from "./provider-config";

afterEach(() => vi.unstubAllGlobals());

it.each([
  ["openai", "gpt-6-luna", "/v1/responses", "max_output_tokens"],
  ["openai-compatible", "local-model", "/v1/chat/completions", "max_tokens"],
  ["anthropic", "claude-sonnet-4-5-20250929", "/v1/messages", "max_tokens"],
  [
    "google",
    "gemini-2.5-flash",
    "/v1beta/models/gemini-2.5-flash:generateContent",
    "generationConfig",
  ],
] as const)(
  "sends bounded %s requests through the existing adapter",
  async (apiType: ApiType, id, path, outputField) => {
    const endpoint =
      apiType === "openai-compatible"
        ? "http://localhost:1234"
        : "https://provider.invalid";
    const fetch = vi.fn(
      async () =>
        new Response('{"error":{"message":"Unauthorized"}}', { status: 401 }),
    );
    vi.stubGlobal("fetch", fetch);
    const model = getProviderModel({
      apiType,
      model: id,
      apiBaseUrl: endpoint,
      apiKey: "synthetic",
    });
    const providerOptions = buildProviderOptions(apiType, 3000, id, 4096, true);
    await expect(
      generateText({
        model,
        prompt: "Say hello",
        maxOutputTokens: providerOutputLimit(4096, providerOptions),
        maxRetries: 0,
        providerOptions: providerOptions as never,
      }),
    ).rejects.toMatchObject({ statusCode: 401 });
    expect(fetch).toHaveBeenCalledOnce();
    const [url, options] = fetch.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(String(url)).toContain(path);
    const body = JSON.parse(String(options.body));
    if (apiType === "google") {
      expect(body[outputField]).toMatchObject({
        maxOutputTokens: 4096,
        thinkingConfig: { thinkingBudget: 2048, includeThoughts: true },
      });
    } else {
      expect(body[outputField]).toBe(4096);
    }
    if (apiType === "openai")
      expect(body).toMatchObject({
        store: false,
        reasoning: { effort: "low", summary: "auto" },
      });
    if (apiType === "anthropic")
      expect(body.thinking).toMatchObject({
        type: "enabled",
        budget_tokens: 2048,
      });
    if (apiType === "openai-compatible") {
      expect(body).not.toHaveProperty("reasoning_effort");
      expect(body).not.toHaveProperty("stream_options");
    }
  },
);
