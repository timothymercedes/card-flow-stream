// Whether a server message is one of the sentences the app has wording for in every language.
// The app no longer downloads all six translation files up front, so the list of known English sentences is kept
// as compact fingerprints in src/i18n/p2/known-sentences.json (regenerate with `bun scripts/i18n/known-sentences.ts`;
// src/test/knownSentences.test.ts fails when the file is out of date).
import known from "@/i18n/p2/known-sentences.json";

/** 32-bit FNV-1a over the sentence, together with its length: two independent facts must both match. */
export function sentenceFingerprint(sentence: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < sentence.length; i++) {
    hash ^= sentence.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${hash.toString(36)}.${sentence.length.toString(36)}`;
}

let set: Set<string> | null = null;
export function isKnownSentence(sentence: string): boolean {
  set ??= new Set((known as { fingerprints: string }).fingerprints.split(" "));
  return set.has(sentenceFingerprint(sentence));
}
