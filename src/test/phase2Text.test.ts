import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { DISCOVERY_TEXT } from "@/lib/discoveryText";
import es from "@/i18n/p2/es.json";
import fr from "@/i18n/p2/fr.json";
import de from "@/i18n/p2/de.json";
import pt from "@/i18n/p2/pt.json";
import ja from "@/i18n/p2/ja.json";
import zh from "@/i18n/p2/zh.json";

const bundles: Record<string, Record<string, string>> = { es, fr, de, pt, ja, zh };

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !name.includes(".test.") ? [path] : [];
  });
}

/** Every sentence written directly inside tx("…"), tx('…') or tx(`…`). */
function usedSentences(): Map<string, string> {
  const pattern = /\btx\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|`([^`$]*)`)/g;
  const used = new Map<string, string>();
  for (const file of sourceFiles("src")) {
    for (const match of readFileSync(file, "utf8").matchAll(pattern)) {
      const raw = match[1] ?? match[2] ?? match[3];
      if (raw === undefined) continue;
      used.set(raw.replace(/\\(["'])/g, "$1"), file);
    }
  }
  return used;
}

describe("seven languages for every page sentence", () => {
  const used = usedSentences();
  it("finds the sentences pages use", () => {
    expect(used.size).toBeGreaterThan(500);
  });
  it("has all six translations for each sentence, with its placeholders", () => {
    const missing: string[] = [];
    for (const [sentence, file] of used) {
      if (sentence in DISCOVERY_TEXT) continue;
      for (const [language, bundle] of Object.entries(bundles)) {
        const text = bundle[sentence];
        const placeholders = sentence.match(/{{\w+}}/g) ?? [];
        if (!text?.trim() || !placeholders.every((p) => text.includes(p))) missing.push(`${language}: ${sentence} (${file})`);
      }
    }
    expect(missing).toEqual([]);
  });
});
