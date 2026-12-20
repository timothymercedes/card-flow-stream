import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import en from "./locales/en.json";

export const SUPPORTED_LANGUAGES = [
  { code: "en", label: "English", flag: "🇺🇸" },
  { code: "es", label: "Español", flag: "🇪🇸" },
  { code: "fr", label: "Français", flag: "🇫🇷" },
  { code: "de", label: "Deutsch", flag: "🇩🇪" },
  { code: "pt", label: "Português", flag: "🇧🇷" },
  { code: "ja", label: "日本語", flag: "🇯🇵" },
  { code: "zh", label: "中文", flag: "🇨🇳" },
] as const;

export type LangCode = (typeof SUPPORTED_LANGUAGES)[number]["code"];

// English ships with the app. Every other language is its own file, downloaded only when a visitor uses that
// language: all six together were more than half of what every page had to download before it could start.
type Wording = Record<string, unknown>;
const interfaceFiles = import.meta.glob<{ default: Wording }>(["./locales/*.json", "!./locales/en.json"]);
const pageFiles = import.meta.glob<{ default: Wording }>(["./p2/*.json", "!./p2/known-sentences.json"]);
/** The order of the translations inside each DISCOVERY_TEXT entry. */
const DISCOVERY_ORDER = ["es", "fr", "de", "pt", "ja", "zh"];

async function loadWording(language: string, namespace: string): Promise<Wording> {
  if (namespace === "translation") return (await interfaceFiles[`./locales/${language}.json`]?.())?.default ?? {};
  if (namespace !== "p2") return {};
  const index = DISCOVERY_ORDER.indexOf(language);
  if (index < 0) return {};
  const [pages, discovery] = await Promise.all([pageFiles[`./p2/${language}.json`]?.(), import("@/lib/discoveryText")]);
  // Page wording first; DISCOVERY_TEXT entries are added on top and win, as before.
  return { ...(pages?.default ?? {}), ...Object.fromEntries(Object.entries(discovery.DISCOVERY_TEXT).map(([key, values]) => [key, values[index]])) };
}

const onDemandLanguages = {
  type: "backend" as const,
  init() { /* nothing to set up */ },
  read(language: string, namespace: string, done: (error: unknown, wording?: Wording) => void) {
    loadWording(language, namespace).then((wording) => done(null, wording), (error: unknown) => done(error));
  },
};

if (!i18n.isInitialized) {
  i18n
    .use(onDemandLanguages)
    .use(initReactI18next)
    .init({
      // "p2" is the page wording keyed by the English sentence itself, so English needs no entries.
      resources: { en: { translation: en, p2: {} } },
      partialBundledLanguages: true,
      ns: ["translation", "p2"],
      defaultNS: "translation",
      // Stable hydration language; LanguageSync restores saved/browser preferences after mount.
      lng: "en",
      fallbackLng: "en",
      supportedLngs: SUPPORTED_LANGUAGES.map((l) => l.code),
      nonExplicitSupportedLngs: true,

      interpolation: { escapeValue: false },
      react: { useSuspense: false },
    });
}

export default i18n;
