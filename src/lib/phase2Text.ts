// Wording for the Phase 2 pages in all seven languages. The English sentence is the key, so a page
// reads naturally and a missing translation falls back to English instead of showing a code.
// src/test/phase2Text.test.ts fails when a sentence used with tx() lacks any of the six translations.
import { useTranslation } from "react-i18next";
import i18n from "@/i18n";
import { DISCOVERY_TEXT } from "./discoveryText";

import es from "@/i18n/p2/es.json";
import fr from "@/i18n/p2/fr.json";
import de from "@/i18n/p2/de.json";
import pt from "@/i18n/p2/pt.json";
import ja from "@/i18n/p2/ja.json";
import zh from "@/i18n/p2/zh.json";

const languages = ["es", "fr", "de", "pt", "ja", "zh"] as const;
/** Page wording per language (src/i18n/p2); DISCOVERY_TEXT entries are added on top and win. */
const PAGE_TEXT: Record<(typeof languages)[number], Record<string, string>> = { es, fr, de, pt, ja, zh };
for (const [index, language] of languages.entries()) {
  i18n.addResourceBundle(language, "p2", PAGE_TEXT[language], true, false);
  i18n.addResourceBundle(language, "p2", Object.fromEntries(Object.entries(DISCOVERY_TEXT).map(([key, values]) => [key, values[index]])), true, true);
}
i18n.addResourceBundle("en", "p2", Object.fromEntries(Object.keys(DISCOVERY_TEXT).map(key => [key, key])), true, false);

export function tx(text: string, vars?: Record<string, string | number>): string {
  return i18n.t(text, { ns: "p2", keySeparator: false, nsSeparator: false, defaultValue: text, ...vars });
}

/**
 * Member purchase screens may show a known, translated server refusal. Unknown provider/database
 * details never bypass localization: they become a safe translated retry message instead.
 */
export function memberErrorText(reason: unknown, fallback = "Please try again."): string {
  const message = reason instanceof Error ? reason.message : typeof reason === "string" ? reason : "";
  const known = !!message && (Object.hasOwn(es, message) || Object.hasOwn(DISCOVERY_TEXT, message));
  return tx(known ? message : fallback);
}

/** Call once at the top of a page or shared component so it redraws when the member changes language. */
export function useTxLanguage(): string {
  return useTranslation().i18n.language;
}
