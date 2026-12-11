import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { type AISlice, aiDefaults, createAISlice } from "./ai";
import { type SystemSlice, systemDefaults, createSystemSlice } from "./system";
import { SETTINGS_VERSION, migrateSettings } from "./migrations";

export type { AISettings, ModelCache } from "./ai";
export type { Language, Theme, SystemSettings } from "./system";

export type SettingsState = AISlice & SystemSlice & { resetAll: () => void };

export const useSettingsStore = create<SettingsState>()(
  persist(
    (...args) => ({
      ...createAISlice(...args),
      ...createSystemSlice(...args),
      resetAll: () =>
        args[0]({ ai: aiDefaults, system: systemDefaults, modelCache: null }),
    }),
    {
      name: "open-builder-settings",
      version: SETTINGS_VERSION,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ ai, system }) => ({ ai, system }),
      merge: (persisted, current) => ({
        ...current,
        ...migrateSettings(persisted, SETTINGS_VERSION),
      }),
      migrate: migrateSettings,
    },
  ),
);
