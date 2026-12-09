// Wording for the Phase 2 pages in all seven languages. The English sentence is the key, so a page
// reads naturally and a missing translation falls back to English instead of showing a code.
// src/test/phase2Text.test.ts fails when a sentence used with tx() lacks any of the six translations.
import { useTranslation } from "react-i18next";
import i18n from "@/i18n";
import { DISCOVERY_TEXT } from "./discoveryText";

const languages = ["es", "fr", "de", "pt", "ja", "zh"] as const;
for (const [index, language] of languages.entries()) {
  i18n.addResourceBundle(language, "p2", Object.fromEntries(Object.entries(DISCOVERY_TEXT).map(([key, values]) => [key, values[index]])), true, false);
}
i18n.addResourceBundle("en", "p2", Object.fromEntries(Object.keys(DISCOVERY_TEXT).map(key => [key, key])), true, false);

export function tx(text: string, vars?: Record<string, string | number>): string {
  return i18n.t(text, { ns: "p2", keySeparator: false, nsSeparator: false, defaultValue: text, ...vars });
}

/** Call once at the top of a page or shared component so it redraws when the member changes language. */
export function useTxLanguage(): string {
  return useTranslation().i18n.language;
}
