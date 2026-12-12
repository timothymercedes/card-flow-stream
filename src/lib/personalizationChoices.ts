import { LISTING_CATEGORIES } from "./listingCategories";
import { SHOPPING_DEPARTMENTS } from "./categoryShoppingConfig";
import { mergeDepartmentInterests } from "./departmentInterests";
import { searchMatches } from "./searchTerm";

export type PersonalizationOption = { value: string; label: string; emoji?: string };

/** Optional shopping topics saved on the existing profile interests list; no new account schema is needed. */
export const SPORTS_INTERESTS: readonly PersonalizationOption[] = [
  { value: "nfl", label: "NFL", emoji: "🏈" },
  { value: "nba", label: "NBA", emoji: "🏀" },
  { value: "mlb", label: "MLB", emoji: "⚾" },
  { value: "nhl", label: "NHL", emoji: "🏒" },
  { value: "wnba", label: "WNBA", emoji: "🏀" },
  { value: "international_soccer", label: "International Soccer", emoji: "⚽" },
  { value: "college_sports", label: "College Sports", emoji: "🎓" },
  { value: "formula_1", label: "Formula 1", emoji: "🏎️" },
  { value: "ufc", label: "UFC", emoji: "🥊" },
  { value: "wwe", label: "WWE", emoji: "🤼" },
];

export const FRANCHISE_INTERESTS: readonly PersonalizationOption[] = [
  { value: "star_wars", label: "Star Wars", emoji: "🌌" },
  { value: "marvel", label: "Marvel", emoji: "🦸" },
  { value: "dc", label: "DC", emoji: "🛡️" },
  { value: "harry_potter", label: "Harry Potter", emoji: "⚡" },
  { value: "disney", label: "Disney", emoji: "🏰" },
  { value: "star_trek", label: "Star Trek", emoji: "🖖" },
  { value: "naruto", label: "Naruto", emoji: "🍥" },
];

export const CARD_INTERESTS: readonly PersonalizationOption[] = LISTING_CATEGORIES.map((c) => ({ value: c.value, label: c.label, emoji: c.emoji }));
export const PERSONALIZATION_TOPIC_OPTIONS: readonly PersonalizationOption[] = [...CARD_INTERESTS, ...SPORTS_INTERESTS, ...FRANCHISE_INTERESTS];
const TOPIC_KEYS = new Set(PERSONALIZATION_TOPIC_OPTIONS.map((o) => o.value));

/** Existing onboarding intent fields are reused, so this window does not create a second set of answers. */
export const ONBOARDING_REASONS = [
  { key: "collecting", label: "Collecting", emoji: "🗂️" },
  { key: "trading", label: "Trading", emoji: "🔁" },
  { key: "buying", label: "Buying", emoji: "🛍️" },
  { key: "selling", label: "Selling", emoji: "💰" },
  { key: "live_shows", label: "Live shows", emoji: "📺" },
  { key: "building", label: "Building collections", emoji: "🧱" },
  { key: "communities", label: "Joining communities", emoji: "👥" },
] as const;

export function selectedPersonalizationTopics(interests: readonly string[] = []): string[] {
  return PERSONALIZATION_TOPIC_OPTIONS.map((o) => o.value).filter((key) => interests.includes(key));
}

/** Keep unknown/older interests, replace only the choices this window manages, and never leave orphan card topics. */
export function mergePersonalizationInterests(previous: readonly string[], departments: readonly string[], topics: readonly string[]): string[] {
  const selectedTopics = selectedPersonalizationTopics(topics);
  const selectedDepartments = [...departments];
  if (selectedTopics.length && !selectedDepartments.includes("collectibles")) selectedDepartments.push("collectibles");
  const unmanaged = previous.filter((value) => !TOPIC_KEYS.has(value));
  return [...new Set([...mergeDepartmentInterests(unmanaged, selectedDepartments), ...selectedTopics])];
}

const INTEREST_LABELS = new Map<string, string>([
  ...SHOPPING_DEPARTMENTS.map((d) => [d.value, d.label] as const),
  ...PERSONALIZATION_TOPIC_OPTIONS.map((o) => [o.value, o.label] as const),
]);

/** Readable names for every shopping interest this window can save. */
export function personalizationInterestLabel(value: string): string | null {
  return INTEREST_LABELS.get(value) ?? null;
}

/**
 * Add a chosen interest to an item's topics when its title names that interest. Category and department
 * matches already arrive in `topics`; this adds title-led choices such as NFL, Marvel or Star Wars.
 */
export function recommendationTopics(title: string, topics: readonly string[], interests: readonly string[]): string[] {
  const out = [...new Set(topics)];
  for (const interest of new Set(interests)) {
    if (out.includes(interest)) continue;
    const label = personalizationInterestLabel(interest);
    if (label && searchMatches(label, [title])) out.push(interest);
  }
  return out;
}
