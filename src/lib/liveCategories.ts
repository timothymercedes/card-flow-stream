// Categories a seller gives a live show. Stored in live_streams.tcg_tags (text[]): fixed categories by their key,
// a subcategory or a seller's own category as "custom:<parent>/<Name>" with the parent key stored beside it, so
// discovery filters and reports that match on the fixed keys keep working without any database change.
import { MATURE_TAG, TCG_TAGS } from "./streamTaxonomy";

export const CUSTOM_PREFIX = "custom:";
export const MAX_SHOW_CATEGORIES = 5;
export const MAX_OWN_CATEGORIES = 2;
export const OWN_CATEGORY_MIN = 2;
export const OWN_CATEGORY_MAX = 32;

export type CategoryOption = { value: string; label: string; emoji: string; parent: string; parentLabel: string | null };

const PARENTS: ReadonlyMap<string, { label: string; emoji: string }> = new Map(TCG_TAGS.map((t) => [t.value as string, { label: t.label as string, emoji: t.emoji as string }]));

/** Suggested subcategories. Each one is searchable and is filed under its parent. */
export const SUBCATEGORIES: Readonly<Record<string, readonly string[]>> = {
  pokemon: ["Pokémon Sealed Boxes", "Pokémon Singles", "Pokémon Graded Slabs", "Vintage Pokémon", "Japanese Pokémon"],
  one_piece: ["One Piece Sealed Boxes", "One Piece Singles"],
  yugioh: ["Yu-Gi-Oh! Singles", "Yu-Gi-Oh! Sealed Boxes"],
  magic: ["Magic Singles", "Magic Sealed Boxes", "Commander Decks"],
  sports: ["Basketball Cards", "Baseball Cards", "Football Cards", "Soccer Cards", "Hockey Cards", "Graded Sports Cards", "Sports Memorabilia"],
  dragon_ball: ["Dragon Ball Singles", "Dragon Ball Sealed Boxes"],
  lorcana: ["Lorcana Singles", "Lorcana Sealed Boxes"],
  electronics: ["Phones & Tablets", "Laptops & Computers", "Headphones & Audio", "Cameras", "Smart Home"],
  fashion: ["Sneakers", "Streetwear", "Handbags", "Vintage Clothing", "Hats & Accessories"],
  gaming: ["Retro Games", "Consoles", "Game Accessories", "PC Gaming"],
  home: ["Kitchen", "Home Decor", "Furniture", "Garden & Outdoor"],
  toys: ["Action Figures", "Funko Pops", "Building Sets", "Plush", "Die-cast Cars"],
  comics: ["Graded Comics", "Manga", "Vintage Comics"],
  watches_jewelry: ["Watches", "Fine Jewelry", "Fashion Jewelry", "Coins & Bullion"],
  automotive: ["Car Parts", "Car Accessories", "Motorcycle Gear"],
  tools: ["Power Tools", "Hand Tools", "Workshop Equipment"],
  random: ["Garage Sale", "Mystery Lots", "Estate Finds"],
};

/** Words that decide where a seller's own category is filed when it matches no suggestion. */
const PARENT_HINTS: ReadonlyArray<readonly [string, RegExp]> = [
  ["pokemon", /pok[eé]mon|pikachu|charizard/i],
  ["one_piece", /one piece|luffy/i],
  ["yugioh", /yu-?gi-?oh/i],
  ["magic", /\bmagic\b|\bmtg\b|commander/i],
  ["dragon_ball", /dragon ?ball/i],
  ["digimon", /digimon/i],
  ["lorcana", /lorcana/i],
  ["flesh_blood", /flesh (and|&) blood/i],
  ["sports", /basketball|baseball|football|soccer|hockey|\bnba\b|\bnfl\b|\bmlb\b|\bnhl\b|\bufc\b|wrestling|golf|sports?/i],
  ["electronics", /phone|tablet|laptop|computer|headphone|speaker|camera|drone|\btv\b|audio|tech|electronic|smart ?watch/i],
  ["fashion", /sneaker|shoe|streetwear|cloth|apparel|handbag|purse|hat\b|jacket|denim|fashion|thrift|vintage tee/i],
  ["gaming", /video ?game|console|nintendo|playstation|xbox|retro game|gaming|\bpc\b/i],
  ["home", /kitchen|decor|furniture|garden|candle|bedding|home|cookware/i],
  ["toys", /toy|figure|funko|lego|building set|plush|doll|die-?cast|hot wheels|model kit/i],
  ["comics", /comic|manga|graphic novel/i],
  ["watches_jewelry", /watch|jewel|ring\b|necklace|bracelet|coin|bullion|gold|silver/i],
  ["automotive", /\bcar\b|auto|truck|motorcycle|wheel|tire/i],
  ["tools", /tool|drill|workshop|hardware/i],
];

/** Names that may never be used as a category: adult, weapons, drugs, hate, counterfeit, off-platform payment, links. */
const PROHIBITED = /\b(porn|xxx|nsfw|nude|nudes|escort|sex|onlyfans|gun|guns|firearm|firearms|ammo|ammunition|rifle|pistol|silencer|explosive|weed|cannabis|marijuana|thc|vape|vapes|cocaine|meth|heroin|fentanyl|opioid|steroid|steroids|counterfeit|replica|replicas|fake|fakes|bootleg|knockoff|stolen|hacked|nazi|kkk|venmo|cashapp|cash app|zelle|paypal|whatsapp|telegram|crypto giveaway|free money)\b|https?:|www\.|\.com\b|@/i;

export type OwnCategoryResult = { ok: true; name: string } | { ok: false; reason: string };

const key = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Cleans a seller's own category name, or says in plain words why it cannot be used. */
export function cleanOwnCategory(raw: string): OwnCategoryResult {
  const name = raw.replace(/[^\p{L}\p{N} &'+.\-!]/gu, " ").replace(/\s+/g, " ").trim();
  if (name.length < OWN_CATEGORY_MIN) return { ok: false, reason: "Type at least two letters." };
  if (name.length > OWN_CATEGORY_MAX) return { ok: false, reason: "Keep a category under 32 characters." };
  if (PROHIBITED.test(raw) || PROHIBITED.test(name)) return { ok: false, reason: "That category is not allowed on PullBid Live." };
  if (!/\p{L}/u.test(name)) return { ok: false, reason: "A category needs a word, not only numbers." };
  if (/(.)\1{3,}/u.test(name) || name.split(" ").length > 5) return { ok: false, reason: "Use a short, plain category name." };
  const words = key(name).split(" ");
  if (new Set(words).size < words.length) return { ok: false, reason: "Use each word once." };
  return { ok: true, name };
}

export const isOwnCategory = (tag: string) => tag.startsWith(CUSTOM_PREFIX);
export const ownCategoryTag = (parent: string, name: string) => `${CUSTOM_PREFIX}${parent}/${name}`;

export function parentForOwnCategory(name: string): string {
  for (const [parent, pattern] of PARENT_HINTS) if (pattern.test(name)) return parent;
  return "other";
}

/** Label, icon and parent for any stored category value; null for values that are not categories (the mature flag). */
export function showCategory(tag: string | null | undefined): CategoryOption | null {
  if (!tag || tag === MATURE_TAG) return null;
  if (isOwnCategory(tag)) {
    const body = tag.slice(CUSTOM_PREFIX.length);
    const slash = body.indexOf("/");
    const parent = slash > 0 && PARENTS.has(body.slice(0, slash)) ? body.slice(0, slash) : "other";
    // Checked again on every read: a name that breaks the rules is never shown, however it was saved.
    const cleaned = cleanOwnCategory(slash > 0 ? body.slice(slash + 1) : body);
    if (!cleaned.ok) return null;
    const label = cleaned.name;
    return { value: tag, label, emoji: PARENTS.get(parent)?.emoji ?? "🏷️", parent, parentLabel: PARENTS.get(parent)?.label ?? null };
  }
  const fixed = PARENTS.get(tag);
  return fixed ? { value: tag, label: fixed.label, emoji: fixed.emoji, parent: tag, parentLabel: null } : null;
}

const FIXED_OPTIONS: CategoryOption[] = TCG_TAGS.map((t) => ({ value: t.value, label: t.label, emoji: t.emoji, parent: t.value, parentLabel: null }));
const SUB_OPTIONS: CategoryOption[] = Object.entries(SUBCATEGORIES).flatMap(([parent, names]) =>
  names.map((name) => ({ value: ownCategoryTag(parent, name), label: name, emoji: PARENTS.get(parent)?.emoji ?? "🏷️", parent, parentLabel: PARENTS.get(parent)?.label ?? null })));
export const CATEGORY_OPTIONS: readonly CategoryOption[] = [...FIXED_OPTIONS, ...SUB_OPTIONS];

/** Categories and subcategories matching what the seller typed: names starting with it first. */
export function searchCategories(query: string, limit = 12): CategoryOption[] {
  const q = key(query);
  if (!q) return [];
  const scored = CATEGORY_OPTIONS.map((option) => {
    const label = key(option.label);
    const parent = key(option.parentLabel ?? "");
    const score = label === q ? 0 : label.startsWith(q) ? 1 : label.split(" ").some((w) => w.startsWith(q)) ? 2 : label.includes(q) ? 3 : parent.includes(q) ? 4 : -1;
    return { option, score };
  }).filter((row) => row.score >= 0);
  return scored.sort((a, b) => a.score - b.score || a.option.label.localeCompare(b.option.label)).slice(0, limit).map((row) => row.option);
}

/** An existing category or subcategory with the same name, so a seller's own entry never duplicates one. */
export function existingCategoryNamed(name: string): CategoryOption | null {
  const wanted = key(name);
  return CATEGORY_OPTIONS.find((option) => key(option.label) === wanted) ?? null;
}

/** The categories a seller picked, in order (first is the primary), without parents that were only added for filing. */
export function chosenCategories(tags: readonly string[] | null | undefined): CategoryOption[] {
  const all = (tags ?? []).map(showCategory).filter((c): c is CategoryOption => !!c);
  const ownParents = new Set(all.filter((c) => isOwnCategory(c.value)).map((c) => c.parent));
  const seen = new Set<string>();
  const out: CategoryOption[] = [];
  for (const c of all) {
    const k = isOwnCategory(c.value) ? `own:${key(c.label)}` : c.value;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(c);
  }
  // A parent stored after one of its own subcategories is filing for discovery, not a second choice.
  const list = tags ?? [];
  const filedOnly = (value: string) => {
    const at = list.indexOf(value);
    return list.some((t, i) => i < at && isOwnCategory(t) && showCategory(t)?.parent === value);
  };
  return out.filter((c) => isOwnCategory(c.value) || !ownParents.has(c.value) || !filedOnly(c.value));
}

export type CategoryChange = { ok: true; tags: string[] } | { ok: false; reason: string };

const withParents = (picked: readonly string[]): string[] => {
  const out: string[] = [];
  const push = (v: string) => { if (!out.includes(v)) out.push(v); };
  for (const tag of picked) { push(tag); const c = showCategory(tag); if (c && isOwnCategory(tag)) push(c.parent); }
  return out;
};
const pickedOnly = (tags: readonly string[]) => chosenCategories(tags).map((c) => c.value);
const extras = (tags: readonly string[]) => tags.filter((t) => !showCategory(t));

/** Adds a category (fixed, suggested or the seller's own), refusing duplicates and more than the limits allow. */
export function addShowCategory(tags: readonly string[], value: string): CategoryChange {
  const option = showCategory(value);
  if (!option) return { ok: false, reason: "That category cannot be used." };
  const picked = pickedOnly(tags);
  const same = (c: CategoryOption) => (isOwnCategory(c.value) && isOwnCategory(value) ? key(c.label) === key(option.label) : c.value === value);
  if (chosenCategories(tags).some(same)) return { ok: false, reason: "You already added that category." };
  if (!isOwnCategory(value) && tags.includes(value)) return { ok: false, reason: "That category is already covered by one you added." };
  if (picked.length >= MAX_SHOW_CATEGORIES) return { ok: false, reason: `A show can have up to ${MAX_SHOW_CATEGORIES} categories. Remove one first.` };
  const suggested = CATEGORY_OPTIONS.some((o) => o.value === value);
  if (isOwnCategory(value) && !suggested) {
    const own = picked.filter((t) => isOwnCategory(t) && !CATEGORY_OPTIONS.some((o) => o.value === t)).length;
    if (own >= MAX_OWN_CATEGORIES) return { ok: false, reason: `A show can have up to ${MAX_OWN_CATEGORIES} categories of your own.` };
  }
  return { ok: true, tags: [...withParents([...picked, value]), ...extras(tags)] };
}

/** Adds what the seller typed: the matching existing category when there is one, otherwise their own, filed under a parent. */
export function addTypedCategory(tags: readonly string[], typed: string): CategoryChange {
  const cleaned = cleanOwnCategory(typed);
  if (!cleaned.ok) return cleaned;
  const existing = existingCategoryNamed(cleaned.name);
  return addShowCategory(tags, existing ? existing.value : ownCategoryTag(parentForOwnCategory(cleaned.name), cleaned.name));
}

export function removeShowCategory(tags: readonly string[], value: string): string[] {
  return [...withParents(pickedOnly(tags).filter((t) => t !== value)), ...extras(tags)];
}

/** Moves a picked category to the front; the first category is the show's primary one. */
export function setPrimaryCategory(tags: readonly string[], value: string): string[] {
  const picked = pickedOnly(tags);
  if (!picked.includes(value)) return [...tags];
  return [...withParents([value, ...picked.filter((t) => t !== value)]), ...extras(tags)];
}

export const primaryCategory = (tags: readonly string[] | null | undefined): CategoryOption | null => chosenCategories(tags)[0] ?? null;

/** Most used first; the fixed order of the category list breaks ties so the result is stable. */
export function popularCategories(counts: Readonly<Record<string, number>>, limit = 8): CategoryOption[] {
  return [...FIXED_OPTIONS].sort((a, b) => (counts[b.value] ?? 0) - (counts[a.value] ?? 0)).slice(0, limit);
}
