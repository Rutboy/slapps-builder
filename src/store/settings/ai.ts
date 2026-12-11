import type { StateCreator } from "zustand";
import {
  DEFAULT_OPENAI_MODEL,
  type ApiType,
} from "../../lib/ai/provider-config";

export interface AISettings {
  apiType: ApiType;
  apiKey: string;
  apiBaseUrl: string;
  model: string;
}

export const aiDefaults: AISettings = {
  apiType: "openai-compatible",
  apiKey: "",
  apiBaseUrl: "",
  model: DEFAULT_OPENAI_MODEL,
};

export interface ModelCache {
  models: string[];
  apiType: string;
  apiBaseUrl: string;
  apiKey: string;
}

export function getCachedModelList(
  ai: AISettings,
  cache: ModelCache | null,
): string[] {
  return cache &&
    cache.apiType === ai.apiType &&
    cache.apiBaseUrl === ai.apiBaseUrl &&
    cache.apiKey === ai.apiKey
    ? cache.models
    : [];
}

export interface AISlice {
  ai: AISettings;
  modelCache: ModelCache | null;
  setAI: (settings: AISettings) => void;
  setModelCache: (cache: ModelCache) => void;
  clearModelCache: () => void;
  isAIConfigured: () => boolean;
}

export const createAISlice: StateCreator<AISlice, [], [], AISlice> = (
  set,
  get,
) => ({
  ai: aiDefaults,
  modelCache: null,
  setAI: (ai) =>
    set((state) => ({
      ai,
      modelCache: getCachedModelList(ai, state.modelCache).length
        ? state.modelCache
        : null,
    })),
  setModelCache: (modelCache) => set({ modelCache }),
  clearModelCache: () => set({ modelCache: null }),
  isAIConfigured: () => {
    const { apiKey, apiBaseUrl, model } = get().ai;
    return Boolean(apiKey.trim() && apiBaseUrl.trim() && model.trim());
  },
});
