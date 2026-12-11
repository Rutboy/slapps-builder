import type { LanguageModelUsage } from "ai";
import type { GeneratorOptions } from "./generator-types";
import type { ApiType } from "./provider-config";

export const GENERATION_LIMITS = {
  modelCalls: 20,
  toolCalls: 60,
  durationMs: 300_000,
  retries: 2,
  repairs: 2,
  consecutiveToolErrors: 3,
  inputTokens: 400_000,
  outputTokens: 96_000,
  outputPerCall: 8192,
} as const;

export const generationStopMessages = {
  model_limit: "The model request limit was reached.",
  tool_limit: "The file tool limit was reached.",
  deadline: "The generation time limit was reached.",
  repeated_tool_error: "Repeated file tool errors stopped generation.",
  token_limit: "The operation token budget was reached.",
  output_limit: "The provider stopped at its output token limit.",
  provider_incomplete: "The provider did not return a complete response.",
  verification_failed: "The latest files still have a blocking project check.",
} as const;

export type GenerationStop = keyof typeof generationStopMessages;
export type GenerationTermination =
  GenerationStop | "model_finished" | "cancelled" | "error";
export type KnownTokenCount = number | "unknown";

export interface GenerationUsage {
  provider: ApiType;
  model: string;
  modelCalls: number;
  toolCalls: number;
  retries: number;
  repairs: number;
  durationMs: number;
  inputTokens: KnownTokenCount;
  outputTokens: KnownTokenCount;
  cachedTokens: KnownTokenCount;
  reasoningTokens: KnownTokenCount;
  finishReason: string | "unknown";
  termination: GenerationTermination;
  verification: "unchecked" | "passed" | "failed";
}

export class GenerationBudgetStop extends Error {
  constructor(readonly code: GenerationStop) {
    super(generationStopMessages[code]);
    this.name = "GenerationBudgetStop";
  }
}

function bounded(value: number | undefined, limit: number, min = 1): number {
  return Number.isSafeInteger(value)
    ? Math.min(limit, Math.max(min, value!))
    : limit;
}

export class OperationBudget {
  readonly started = performance.now();
  readonly modelLimit: number;
  readonly toolLimit: number;
  readonly durationMs: number;
  readonly retryLimit: number;
  modelCalls = 0;
  toolCalls = 0;
  retries = 0;
  repairs = 0;
  verification: GenerationUsage["verification"] = "unchecked";
  private toolErrors = 0;
  private readonly errorsByTool = new Map<string, number>();
  private outputReserved = 0;
  private inputObserved = 0;
  private finishReason = "unknown";
  private readonly callUsage: Array<LanguageModelUsage | undefined> = [];

  constructor(options: GeneratorOptions) {
    this.modelLimit = bounded(
      options.maxIterations,
      GENERATION_LIMITS.modelCalls,
    );
    this.toolLimit = bounded(options.maxToolCalls, GENERATION_LIMITS.toolCalls);
    this.durationMs = bounded(
      options.maxDurationMs,
      GENERATION_LIMITS.durationMs,
    );
    this.retryLimit = bounded(options.maxRetries, GENERATION_LIMITS.retries, 0);
  }

  checkModelAvailable(): void {
    if (this.modelCalls >= this.modelLimit)
      throw new GenerationBudgetStop("model_limit");
    if (
      this.outputReserved >= GENERATION_LIMITS.outputTokens ||
      this.inputObserved >= GENERATION_LIMITS.inputTokens
    ) {
      throw new GenerationBudgetStop("token_limit");
    }
  }

  startModelCall(cap: number): number {
    this.checkModelAvailable();
    const limit = Math.min(
      cap,
      GENERATION_LIMITS.outputTokens - this.outputReserved,
    );
    this.modelCalls++;
    this.finishReason = "unknown";
    this.outputReserved += limit;
    return limit;
  }

  completeModelCall(
    limit: number,
    usage?: LanguageModelUsage,
    finishReason?: string,
  ): void {
    this.callUsage[this.modelCalls - 1] = usage;
    this.finishReason = finishReason ?? "unknown";
    if (Number.isFinite(usage?.inputTokens))
      this.inputObserved += usage!.inputTokens!;
    if (Number.isFinite(usage?.outputTokens))
      this.outputReserved += usage!.outputTokens! - limit;
  }

  startToolCall(): void {
    if (this.toolCalls >= this.toolLimit)
      throw new GenerationBudgetStop("tool_limit");
    this.toolCalls++;
  }

  completeToolCall(failedTool?: string): void {
    this.toolErrors = failedTool ? this.toolErrors + 1 : 0;
    const failures = failedTool
      ? (this.errorsByTool.get(failedTool) ?? 0) + 1
      : 0;
    if (failedTool) this.errorsByTool.set(failedTool, failures);
    if (
      this.toolErrors >= GENERATION_LIMITS.consecutiveToolErrors ||
      failures >= GENERATION_LIMITS.consecutiveToolErrors
    )
      throw new GenerationBudgetStop("repeated_tool_error");
  }

  report(
    provider: ApiType,
    model: string,
    termination: GenerationTermination,
  ): GenerationUsage {
    const sum = (
      pick: (usage?: LanguageModelUsage) => number | undefined,
    ): KnownTokenCount => {
      if (this.modelCalls === 0) return "unknown";
      let total = 0;
      for (let index = 0; index < this.modelCalls; index++) {
        const value = pick(this.callUsage[index]);
        if (value === undefined || !Number.isFinite(value)) return "unknown";
        total += value;
      }
      return total;
    };
    return {
      provider,
      model,
      termination,
      modelCalls: this.modelCalls,
      toolCalls: this.toolCalls,
      retries: this.retries,
      repairs: this.repairs,
      durationMs: Math.round(performance.now() - this.started),
      finishReason: this.finishReason,
      verification: this.verification,
      inputTokens: sum((usage) => usage?.inputTokens),
      outputTokens: sum((usage) => usage?.outputTokens),
      cachedTokens: sum((usage) => usage?.inputTokenDetails?.cacheReadTokens),
      reasoningTokens: sum(
        (usage) => usage?.outputTokenDetails?.reasoningTokens,
      ),
    };
  }
}
