// ============================================================================
//  ai-provider.ts
//  AI SDK Provider 工厂 —— 根据 apiType 创建对应的 AI SDK Provider 实例
// ============================================================================

import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  type LanguageModel,
  wrapLanguageModel,
  extractReasoningMiddleware,
} from "ai";
import { resolveBaseURL } from "./provider-config";
import type { ApiType, ProviderConfig } from "./provider-config";
import type { OpenAILanguageModelResponsesOptions } from "@ai-sdk/openai";
import type { AnthropicLanguageModelOptions } from "@ai-sdk/anthropic";
import type { GoogleLanguageModelOptions } from "@ai-sdk/google";

export {
  DEFAULT_BASE_URLS,
  fetchModelList,
  resolveBaseURL,
} from "./provider-config";
export type { ApiType, ProviderConfig } from "./provider-config";

// ─── URL Helpers ─────────────────────────────────────────────────────────────

/**
 * 从 baseURL 中提取 hostname 作为 provider name
 */
function getHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "custom";
  }
}

// ─── Provider Factory ────────────────────────────────────────────────────────

/**
 * 根据 apiType 创建对应的 AI SDK provider 实例并返回 LanguageModel
 */
export function getProviderModel(config: ProviderConfig): LanguageModel {
  const { apiType, apiBaseUrl, apiKey, model, headers } = config;
  const baseURL = resolveBaseURL(apiBaseUrl, apiType);

  let lm: LanguageModel;

  switch (apiType) {
    case "openai": {
      const provider = createOpenAI({
        apiKey,
        baseURL,
        headers,
      });
      lm = provider.responses(model);
      break;
    }

    case "anthropic": {
      const provider = createAnthropic({
        apiKey,
        baseURL,
        headers: {
          "anthropic-dangerous-direct-browser-access": "true",
          ...headers,
        },
      });
      lm = provider(model);
      break;
    }

    case "google": {
      const provider = createGoogleGenerativeAI({
        apiKey,
        baseURL,
        headers,
      });
      lm = provider(model);
      break;
    }

    case "openai-compatible":
    default: {
      const provider = createOpenAICompatible({
        name: getHostname(baseURL),
        baseURL,
        apiKey,
        headers,
      });
      lm = provider(model);
      break;
    }
  }

  // openai / anthropic / google 都有专用的 reasoning 通道，AI SDK 已直接解析。
  // 只为 openai-compatible 包装 <think> 提取中间件（兼容 DeepSeek 等会用 <think> 标签的厂商），
  // 避免对其他 provider 造成无谓开销和误把代码注释中的 <think> 当作 reasoning。
  if (apiType === "openai-compatible") {
    return wrapLanguageModel({
      model: lm,
      middleware: extractReasoningMiddleware({ tagName: "think" }),
    });
  }
  return lm;
}

// ─── Provider Options ────────────────────────────────────────────────────────

/**
 * 根据 apiType 构建 provider 专属的 reasoning/thinking 选项
 */
export function buildProviderOptions(
  apiType: ApiType,
  thinkingBudget: number,
  model: string,
  outputLimit: number,
  thinking: boolean,
): Record<string, Record<string, unknown>> | undefined {
  switch (apiType) {
    case "anthropic":
      if (
        !thinking ||
        !/^claude-(?:opus|sonnet|haiku)-4(?:-[0-5])?(?:-20\d{6})?(?:-latest)?$/.test(
          model,
        ) ||
        outputLimit < 2048
      )
        return;
      return {
        anthropic: {
          thinking: {
            type: "enabled",
            budgetTokens: Math.min(
              Math.floor(outputLimit / 2),
              Math.max(1024, thinkingBudget),
            ),
          },
        } satisfies AnthropicLanguageModelOptions,
      };

    case "openai":
      return {
        openai: {
          store: false,
          ...(thinking &&
            model === "gpt-6-luna" && {
              reasoningEffort: "low",
              reasoningSummary: "auto",
            }),
        } satisfies OpenAILanguageModelResponsesOptions,
      };

    case "google":
      if (!thinking) return;
      if (/^gemini-2\.5-(?:pro|flash)/.test(model)) {
        return {
          google: {
            thinkingConfig: {
              thinkingBudget: Math.max(
                128,
                Math.min(Math.floor(outputLimit / 2), thinkingBudget),
              ),
              includeThoughts: true,
            },
          } satisfies GoogleLanguageModelOptions,
        };
      }
      if (!/^gemini-3/.test(model)) return;
      return {
        google: {
          thinkingConfig: { thinkingLevel: "low", includeThoughts: true },
        } satisfies GoogleLanguageModelOptions,
      };

    case "openai-compatible":
      return;
  }
}

/** Anthropic's adapter treats maxOutputTokens as the visible token allowance
 * and adds the configured thinking tokens to max_tokens on the wire. */
export function providerOutputLimit(
  outputLimit: number,
  options: ReturnType<typeof buildProviderOptions>,
): number {
  const thinking = options?.anthropic?.thinking as
    { budgetTokens: number } | undefined;
  return outputLimit - (thinking?.budgetTokens ?? 0);
}
