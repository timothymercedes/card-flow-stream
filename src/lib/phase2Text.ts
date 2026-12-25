// Wording for the Phase 2 pages in all seven languages. The English sentence is the key, so a page
// reads naturally and a missing translation falls back to English instead of showing a code.
// src/test/phase2Text.test.ts fails when a sentence used with tx() lacks any of the six translations.
import { useTranslation } from "react-i18next";
import i18n from "@/i18n";
import { isKnownSentence } from "./knownSentences";

// Each language's wording (src/i18n/p2 plus DISCOVERY_TEXT on top) is loaded by src/i18n when that language is used.

export function tx(text: string, vars?: Record<string, string | number>): string {
  return i18n.t(text, { ns: "p2", keySeparator: false, nsSeparator: false, defaultValue: text, ...vars });
}

/**
 * Member purchase screens may show a known, translated server refusal. Unknown provider/database
 * details never bypass localization: they become a safe translated retry message instead.
 */
export function memberErrorText(reason: unknown, fallback = "Please try again.", vars?: Record<string, string | number>): string {
  const message = reason instanceof Error ? reason.message : typeof reason === "string" ? reason : "";
  const known = !!message && isKnownSentence(message);
  // Names that travel beside a known sentence (a product title, a count) fill its {{gaps}}; they are never the sentence.
  return known ? tx(message, vars) : tx(fallback);
}

/** Call once at the top of a page or shared component so it redraws when the member changes language. */
export function useTxLanguage(): string {
  return useTranslation().i18n.language;
}
