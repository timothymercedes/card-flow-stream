// Writes src/i18n/p2/known-sentences.json: fingerprints of every English sentence that has page wording in all
// languages (the keys of src/i18n/p2/es.json plus DISCOVERY_TEXT). Run: bun scripts/i18n/known-sentences.ts
import { writeFileSync } from "node:fs";
import es from "../../src/i18n/p2/es.json";
import { DISCOVERY_TEXT } from "../../src/lib/discoveryText";
import { sentenceFingerprint } from "../../src/lib/knownSentences";

export function knownSentenceFingerprints(): string {
  const all = new Set([...Object.keys(es), ...Object.keys(DISCOVERY_TEXT)].map(sentenceFingerprint));
  return [...all].sort().join(" ");
}

if (import.meta.main) {
  writeFileSync(new URL("../../src/i18n/p2/known-sentences.json", import.meta.url), JSON.stringify({ fingerprints: knownSentenceFingerprints() }) + "\n");
  console.log("known-sentences.json written");
}
