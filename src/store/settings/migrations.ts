import { aiDefaults, type AISettings } from "./ai";
import {
  normalizeSystemSettings,
  systemDefaults,
  type SystemSettings,
} from "./system";

export const SETTINGS_VERSION = 25;

export function migrateSettings(
  persisted: unknown,
  version: number,
): {
  ai: AISettings;
  system: SystemSettings;
} {
  const state =
    persisted && typeof persisted === "object"
      ? (persisted as {
          ai?: Partial<AISettings> & { apiUrl?: unknown };
          system?: Partial<SystemSettings>;
        })
      : {};
  const legacy = state.ai;
  const { apiType, apiKey, apiBaseUrl, model } = legacy ?? {};
  const initialUrl =
    version === 0 && typeof legacy?.apiUrl === "string"
      ? legacy.apiUrl.replace(/\/chat\/completions$/, "").replace(/\/+$/, "")
      : aiDefaults.apiBaseUrl;
  const provider =
    apiType === "openai" || apiType === "anthropic" || apiType === "google"
      ? apiType
      : aiDefaults.apiType;
  const needsLegacyModel =
    version < 17 &&
    (provider === "openai" || provider === "openai-compatible") &&
    (typeof model !== "string" || !model.trim());
  return {
    ai: {
      apiType: provider,
      apiKey: typeof apiKey === "string" ? apiKey : aiDefaults.apiKey,
      apiBaseUrl: typeof apiBaseUrl === "string" ? apiBaseUrl : initialUrl,
      model:
        typeof model === "string" && !needsLegacyModel
          ? model
          : aiDefaults.model,
    },
    system: normalizeSystemSettings({ ...systemDefaults, ...state.system }),
  };
}
