import type { StateCreator } from "zustand";

export type Language = "system" | "zh" | "en" | "ru";
export type Theme = "system" | "light" | "dark";

export const IMAGE_COMPRESSION_DEFAULT_QUALITY = 0.85;
export const IMAGE_COMPRESSION_MIN_QUALITY = 0.01;
export const IMAGE_COMPRESSION_MAX_QUALITY = 1;

export interface SystemSettings {
  language: Language;
  theme: Theme;
  customSystemPrompt: string;
  imageCompressionEnabled: boolean;
  imageCompressionQuality: number;
}

export const systemDefaults: SystemSettings = {
  language: "system",
  theme: "system",
  customSystemPrompt: "",
  imageCompressionEnabled: true,
  imageCompressionQuality: IMAGE_COMPRESSION_DEFAULT_QUALITY,
};

export function normalizeSystemSettings(
  settings: SystemSettings,
): SystemSettings {
  const candidate = settings as SystemSettings & {
    imageCompressionEnabled?: unknown;
    imageCompressionQuality?: unknown;
  };
  return {
    language: settings.language,
    theme: settings.theme,
    customSystemPrompt:
      typeof settings.customSystemPrompt === "string"
        ? settings.customSystemPrompt
        : systemDefaults.customSystemPrompt,
    imageCompressionEnabled:
      typeof candidate.imageCompressionEnabled === "boolean"
        ? candidate.imageCompressionEnabled
        : systemDefaults.imageCompressionEnabled,
    imageCompressionQuality:
      typeof candidate.imageCompressionQuality === "number" &&
      Number.isFinite(candidate.imageCompressionQuality) &&
      candidate.imageCompressionQuality >= IMAGE_COMPRESSION_MIN_QUALITY &&
      candidate.imageCompressionQuality <= IMAGE_COMPRESSION_MAX_QUALITY
        ? candidate.imageCompressionQuality
        : systemDefaults.imageCompressionQuality,
  };
}

export interface SystemSlice {
  system: SystemSettings;
  setSystem: (settings: SystemSettings) => void;
}

export const createSystemSlice: StateCreator<
  SystemSlice,
  [],
  [],
  SystemSlice
> = (set) => ({
  system: systemDefaults,
  setSystem: (settings) => set({ system: normalizeSystemSettings(settings) }),
});
