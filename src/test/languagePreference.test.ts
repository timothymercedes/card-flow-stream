import { describe, expect, it } from "vitest";
import { preferredInterfaceLanguage } from "@/lib/languagePreference";
describe("Saved interface language after hydration", () => {
  it.each(["en", "es", "fr", "de", "pt", "ja", "zh"])("preserves the chosen %s language on reload", language => { expect(preferredInterfaceLanguage(language, "en-US")).toBe(language); });
  it("uses a supported browser language only when no saved preference is valid", () => { expect(preferredInterfaceLanguage("invalid", "pt-BR")).toBe("pt"); expect(preferredInterfaceLanguage(null, "ja-JP")).toBe("ja"); });
  it("normalizes saved regional codes and falls back safely", () => { expect(preferredInterfaceLanguage(" ZH-cn ", "fr")).toBe("zh"); expect(preferredInterfaceLanguage(null, "unknown")).toBe("en"); });
});
