// Flex Live preferences: the member's usual starting choices, kept inside the existing account-synced
// activity record so they follow the account to every device. They only fill in the start screen: who may
// watch, invitations, consent, camera and microphone permission, blocking and age checks are decided by the
// existing server rules at the moment a Flex Live starts, never by these values.
import { MATURE_TAG, TCG_TAGS, type TcgTag } from "./streamTaxonomy";

export const MAX_FLEX_CATEGORIES = 5;
export type FlexAudience = "public" | "private";
export type FlexPreferences = { audience: FlexAudience; categories: TcgTag[]; matureWarning: boolean };
export const DEFAULT_FLEX: FlexPreferences = { audience: "public", categories: [], matureWarning: false };

/** The categories a member may choose as usual ones; the 18+ marker is its own switch, never a category. */
export const FLEX_CATEGORY_CHOICES = TCG_TAGS.filter((t) => (t.value as string) !== MATURE_TAG);

/** Anything unknown, repeated or beyond the limit is dropped, so a saved value can never break the start screen. */
export function normalizeFlex(value: unknown): FlexPreferences {
  const row = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const allowed = new Set<string>(FLEX_CATEGORY_CHOICES.map((t) => t.value));
  const categories: TcgTag[] = [];
  for (const raw of Array.isArray(row["categories"]) ? row["categories"] : []) {
    if (typeof raw !== "string" || !allowed.has(raw) || categories.includes(raw as TcgTag)) continue;
    categories.push(raw as TcgTag);
    if (categories.length === MAX_FLEX_CATEGORIES) break;
  }
  return { audience: row["audience"] === "private" ? "private" : "public", categories, matureWarning: row["matureWarning"] === true };
}

export function toggleFlexCategory(p: FlexPreferences, tag: TcgTag): FlexPreferences {
  if (p.categories.includes(tag)) return { ...p, categories: p.categories.filter((c) => c !== tag) };
  if (p.categories.length >= MAX_FLEX_CATEGORIES) return p;
  return normalizeFlex({ ...p, categories: [...p.categories, tag] });
}
