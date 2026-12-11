import { useSettingsStore } from "../store/settings";
import { zh } from "./zh";
import { en } from "./en";
import { ru } from "./ru";

const translations = { zh, en, ru };
export type Translations = typeof zh;
export type ResolvedLocale = keyof typeof translations;

/** Resolve explicit settings and browser language tags to a supported locale. */
export function resolveLocale(lang: string): ResolvedLocale {
  const preferred = (
    lang === "system" && typeof navigator !== "undefined"
      ? navigator.language
      : lang
  )
    .split("-")[0]
    .toLowerCase();
  return preferred === "zh" || preferred === "ru" ? preferred : "en";
}

export function getResolvedLocale(): ResolvedLocale {
  return resolveLocale(useSettingsStore.getState().system.language);
}

export function getT(): Translations {
  return translations[getResolvedLocale()];
}

export function useResolvedLocale(): ResolvedLocale {
  const language = useSettingsStore((s) => s.system.language);
  return resolveLocale(language);
}

export function useT(): Translations {
  return translations[useResolvedLocale()];
}
