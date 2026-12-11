import {
  WebAppGenerator,
  GeneratorOptions,
  GeneratorEvents,
  ProjectFiles,
} from "./generator";
import type { ApiType } from "./provider";
import {
  defaultModelForApiType,
  DEFAULT_OPENAI_MODEL,
} from "./provider-config";

export interface OpenAIClientConfig {
  apiType?: ApiType;
  apiBaseUrl?: string;
  apiKey: string;
  model?: string;
  stream?: boolean;
}

export function createOpenAIGenerator(
  config: OpenAIClientConfig,
  events?: GeneratorEvents,
  initialFiles?: ProjectFiles,
  extras?: Omit<
    GeneratorOptions,
    "apiType" | "apiBaseUrl" | "apiKey" | "model" | "stream" | "initialFiles"
  >,
): WebAppGenerator {
  const apiType = config.apiType ?? "openai-compatible";
  const options: GeneratorOptions = {
    apiType,
    apiBaseUrl: config.apiBaseUrl || "https://api.openai.com",
    apiKey: config.apiKey,
    model:
      config.model || defaultModelForApiType(apiType) || DEFAULT_OPENAI_MODEL,
    stream: config.stream ?? true,
    initialFiles,
    ...(extras ?? {}),
  };

  return new WebAppGenerator(options, events);
}
