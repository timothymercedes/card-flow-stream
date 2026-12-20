import { describe, expect, it } from "vitest";
import known from "@/i18n/p2/known-sentences.json";
import es from "@/i18n/p2/es.json";
import { DISCOVERY_TEXT } from "@/lib/discoveryText";
import { isKnownSentence } from "@/lib/knownSentences";
import { knownSentenceFingerprints } from "../../scripts/i18n/known-sentences";
import i18n from "@/i18n";
import { tx } from "@/lib/phase2Text";

describe("known member sentences", () => {
  it("is up to date with the translation files (run: bun scripts/i18n/known-sentences.ts)", () => {
    expect(known.fingerprints).toBe(knownSentenceFingerprints());
  });
  it("recognises every translated sentence and nothing private", () => {
    for (const sentence of [...Object.keys(es), ...Object.keys(DISCOVERY_TEXT)]) expect(isKnownSentence(sentence)).toBe(true);
    for (const detail of ["PRIVATE_PROVIDER_FAILURE", "duplicate key value violates unique constraint", "", "private provider detail"]) expect(isKnownSentence(detail)).toBe(false);
  });
});

describe("languages load on demand", () => {
  it("answers in English at once, without loading another language", () => {
    expect(i18n.isInitialized).toBe(true);
    expect(i18n.t("settings.saved")).not.toBe("settings.saved");
    expect(tx("Please try again.")).toBe("Please try again.");
    expect(i18n.hasResourceBundle("es", "p2")).toBe(false);
  });
  it("loads a language's interface and page wording before switching to it", async () => {
    await i18n.changeLanguage("es");
    expect(tx("Please try again.")).toBe((es as Record<string, string>)["Please try again."]);
    expect(tx("Stories")).toBe(DISCOVERY_TEXT["Stories"][0]);
    expect(i18n.t("settings.saved")).not.toBe("settings.saved");
    expect(i18n.hasResourceBundle("fr", "p2")).toBe(false);
    await i18n.changeLanguage("en");
    expect(tx("Stories")).toBe("Stories");
  });
});
