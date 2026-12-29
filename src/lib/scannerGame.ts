// Map a free-form scanner category (from scan-card) to a canonical game id
// understood by the card-price / card-catalog edge functions.
export type ScannerGame =
  | "pokemon"
  | "yugioh"
  | "mtg"
  | "onepiece"
  | "lorcana"
  | "dbs_fusion"
  | "swu"
  | "fab"
  | "sports"
  | "other";

export function categoryToGameId(category: string | null | undefined): ScannerGame {
  const c = String(category || "").toLowerCase();
  if (!c) return "pokemon";
  if (/pok[eé]mon/.test(c)) return "pokemon";
  if (/yu.?gi.?oh|ygo/.test(c)) return "yugioh";
  if (/magic|mtg|gathering/.test(c)) return "mtg";
  if (/one ?piece/.test(c)) return "onepiece";
  if (/lorcana|disney/.test(c)) return "lorcana";
  if (/dragon ?ball|dbs|fusion world/.test(c)) return "dbs_fusion";
  if (/star ?wars|swu/.test(c)) return "swu";
  if (/flesh.*blood|\bfab\b/.test(c)) return "fab";
  if (/sport|topps|panini|upper deck|bowman|donruss|fleer|score/.test(c)) return "sports";
  return "other";
}

export function isPokemonCategory(category: string | null | undefined) {
  return categoryToGameId(category) === "pokemon";
}

/** The app's own default for a card whose game is not known ("Trading Card"): a card, searched across every card game by name. */
export function isGenericCardCategory(category: string | null | undefined): boolean {
  return /^(?:trading cards?|tcg|ccg|collectible card games?|trading card games?)$/.test(String(category ?? "").trim().toLowerCase());
}

/** A sports card named with its sport, as the scanner writes it ("Sports - Basketball"); never sports merchandise. */
function isSportCardCategory(name: string): boolean {
  if (/outdoor|equipment|apparel|clothing|gear|fitness|memorabilia|jersey|shoe/.test(name)) return false;
  return /^sports?(?: cards?)?\s*[-–—:/]\s*[a-z]/.test(name) || /^(?:basketball|baseball|football|hockey|soccer|golf|tennis|wrestling|racing|ufc|mma|boxing|f1|formula 1) (?:trading )?cards?$/.test(name);
}

/**
 * The category a card saved without one is matched under: "Trading Card" when the member gave card details (a set or a
 * card number), otherwise none, because the Vault also holds merchandise and a blank category alone is not a card.
 */
export function cardMatchCategory(category: string | null | undefined, details: { set?: string | null; number?: string | null }): string | undefined {
  if (category?.trim()) return category;
  return details.set?.trim() || details.number?.trim() ? "Trading Card" : undefined;
}

/** Card catalogues never receive general merchandise or an unknown category. Missing categories are not Pokémon. */
export function supportsCardCatalog(category: string | null | undefined): boolean {
  if (!category?.trim()) return false;
  if (isGenericCardCategory(category) || isSportCardCategory(category.trim().toLowerCase())) return true;
  const name = category.trim().toLowerCase().replace(/\s+(?:tcg|trading cards|cards)$/, "");
  return /^(?:pok[eé]mon|yu[- ]?gi[- ]?oh!?|yugioh|ygo|magic(?::? the gathering)?|mtg|one ?piece|lorcana|disney lorcana|dragon ball(?: super| fusion world)?|dbs|dbs_fusion|star wars unlimited|swu|flesh and blood|fab|sports|sports_cards)$/.test(name);
}
