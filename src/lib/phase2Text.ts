// Wording for the Phase 2 pages in all seven languages. The English sentence is the key, so a page
// reads naturally and a missing translation falls back to English instead of showing a code.
// src/test/phase2Text.test.ts fails when a sentence used with tx() lacks any of the six translations.
import { useTranslation } from "react-i18next";
import i18n from "@/i18n";

export function tx(text: string, vars?: Record<string, string | number>): string {
  return i18n.t(text, { ns: "p2", keySeparator: false, nsSeparator: false, defaultValue: text, ...vars });
}

/** Call once at the top of a page or shared component so it redraws when the member changes language. */
export function useTxLanguage(): string {
  return useTranslation().i18n.language;
}
