import type { ToolExecutionOutput } from "../ai/generator-types";

export const TOOL_RESULT_LIMITS = {
  maxModelResultChars: 160_000,
} as const;

export function normalizeToolResultForModel(result: string): {
  result: string;
  truncated: boolean;
} {
  if (result.length <= TOOL_RESULT_LIMITS.maxModelResultChars) {
    return { result, truncated: false };
  }
  return {
    result:
      result.slice(0, TOOL_RESULT_LIMITS.maxModelResultChars) +
      `\n\n[tool result truncated after ${TOOL_RESULT_LIMITS.maxModelResultChars} chars]`,
    truncated: true,
  };
}

/** Preserve rich custom-tool data while keeping the legacy text contract
 * bounded and deterministic. */
export function normalizeToolExecutionOutput(
  value: string | ToolExecutionOutput,
): ToolExecutionOutput {
  const output = typeof value === "string" ? { text: value } : value;
  const normalized = normalizeToolResultForModel(output.text);
  return {
    ...output,
    text: normalized.result,
    modelOutput:
      output.modelOutput ??
      (output.isError
        ? { type: "error-text", value: normalized.result }
        : { type: "text", value: normalized.result }),
  };
}

export async function toolResult<T>(
  promise: Promise<T>,
  shape: (value: T) => Record<string, unknown>,
): Promise<string> {
  try {
    return JSON.stringify({ ok: true, ...shape(await promise) });
  } catch (err) {
    return JSON.stringify({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
