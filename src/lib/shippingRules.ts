// PullBid Live shipping rules (pure, client-safe).
// Individual raw trading cards (shipped in a top loader): 1–2 cards cost the
// buyer $0.80; 3+ cards rise with weight. The seller may instead offer free
// shipping (seller pays postage) or require a tracked bubble mailer.
// Card orders worth $20+ always upgrade from an envelope to a tracked bubble mailer.
// Everything else (slabs, sealed, bulk, accessories, general merchandise)
// pays the real package cost. Buyers never pay less than estimated postage
// on paid-shipping orders, so seller typos can't create shipping losses.
// PB Bazaar is supplier-managed and never uses these rules.

export type ShipItemKind = "single_card" | "graded_card" | "sealed" | "bulk_lot" | "accessory" | "general";
export type Parcel = { weightOz: number; lengthIn: number; widthIn: number; heightIn: number };

export const CARD_START_CENTS = 80;
export const CARD_TRACKED_VALUE_CENTS = 2000;
const ENVELOPE_MAX_OZ = 3.5;
/** Envelope plus one card in a top loader; each further top-loaded card adds the same. */
const ENVELOPE_BASE_OZ = 0.2;
const TOPLOADED_CARD_OZ = 0.4;
/** A letter may be at most 1/4 inch thick (USPS). */
const ENVELOPE_MAX_THICKNESS_IN = 0.25;
/**
 * Planning figures for a packed envelope: paper, one top loader, and three top loaders lying side by side per layer
 * (three 3-inch top loaders fit a 9.5-inch business envelope). There is no fixed number of cards per envelope (Owner
 * rule, Dec 19 2026): the estimate only says whether the finished envelope is still expected to be a letter by weight
 * and thickness, and the seller's own measurements of the finished envelope decide when postage is printed.
 */
const ENVELOPE_PAPER_IN = 0.02;
const TOPLOADER_THICKNESS_IN = 0.06;
const TOPLOADERS_PER_LAYER = 3;
/** USPS letter prices: each ounce after the first, and the surcharge for an envelope its machines cannot sort. Checked against provider quotes by scripts/easypost-test-mode. */
export const LETTER_EXTRA_OZ_CENTS = 29;
export const NONMACHINABLE_SURCHARGE_CENTS = 49;

/** The finished envelope a number of top-loaded cards is expected to make. The seller's own measurements replace this when postage is printed. */
export function envelopeEstimate(cardCount: number): { weightOz: number; thicknessIn: number; lengthIn: number; heightIn: number } {
  const count = Math.max(1, Math.floor(cardCount));
  const layers = Math.ceil(count / TOPLOADERS_PER_LAYER);
  return {
    weightOz: Math.round((ENVELOPE_BASE_OZ + TOPLOADED_CARD_OZ * count) * 100) / 100,
    thicknessIn: Math.round((ENVELOPE_PAPER_IN + TOPLOADER_THICKNESS_IN * layers) * 100) / 100,
    // One card fits a 6 x 4 envelope; two side by side need a business envelope.
    lengthIn: count > 1 ? 9.5 : 6, heightIn: count > 1 ? 4.125 : 4,
  };
}
/** True when the envelope those cards are expected to make is still a letter by weight (3.5 oz) and thickness (1/4 inch). Never a card count of its own. */
export function fitsLetterEnvelope(cardCount: number): boolean {
  const e = envelopeEstimate(cardCount);
  return e.weightOz <= ENVELOPE_MAX_OZ && e.thicknessIn <= ENVELOPE_MAX_THICKNESS_IN;
}
/** The seller's statement on a card listing that the packed envelope is stiff and will not bend (product_details.envelope_stiff). */
export const resolveEnvelopeStiff = (v: unknown): boolean => v === true;

/** A Live show has no listing, so the seller states a stiff envelope by choosing this package for the show's next sales. */
export const STIFF_ENVELOPE_METHOD = "Stiff envelope";
/** Exactly that package: a seller's own wording that merely mentions "stiff" never adds the surcharge. */
export const methodSaysStiff = (method: unknown): boolean => typeof method === "string" && method.trim().toLowerCase() === STIFF_ENVELOPE_METHOD.toLowerCase();

/** A card listing's shipping choice: $0.80-start envelope, tracked mailer, or seller-paid. */
export type CardShipOption = "standard" | "tracked" | "free";
export function resolveCardShip(option: unknown, shippingMode?: unknown): CardShipOption {
  if (option === "standard" || option === "tracked" || option === "free") return option;
  return shippingMode === "free" ? "free" : "standard";
}

/** "Charizard in top loader" is a card; "25 top loaders" is a supply. */
const PROTECTED_CARD = /(?:\b(?:in|with|inside|includes?|comes (?:in|with)|ships? (?:in|with)|shipped (?:in|with))|w\/|\+)\s*(?:(?:a|an|its|the|new|free|hard|soft|penny|rigid|semi[- ]?rigid|plastic)\s+)*(?:top ?loaders?|hard ?loaders?|sleeves?|card savers?)\b|\b(?:top ?loaders?|hard ?loaders?|sleeves?|card savers?)\s+included\b/g;

const CARD_CATEGORIES = new Set([
  "pokemon", "one_piece", "magic", "mtg", "yugioh", "dragon_ball", "lorcana",
  "digimon", "weiss", "sports", "baseball", "basketball", "football", "hockey",
  "soccer", "star_wars", "flesh_and_blood", "union_arena", "tcg", "trading_cards",
]);

/** Card games also arrive as display names ("Pokémon", "One Piece", "Yu-Gi-Oh!", "Magic: The Gathering"). */
const CARD_CATEGORY_ALIASES = new Set([
  ...[...CARD_CATEGORIES].map((k) => k.replace(/[^a-z0-9]/g, "")),
  "magicthegathering", "disneylorcana", "weissschwarz", "dragonballsuper", "dragonballz", "sportscards", "tradingcardgames", "pokemontcg", "onepiecetcg",
]);

/** Accents, capitals, spaces and punctuation never decide whether something is a trading card. */
export function isCardCategory(category?: string | null): boolean {
  const compact = (category || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return compact.length > 0 && CARD_CATEGORY_ALIASES.has(compact);
}

export function classifyShipItem(input: {
  category?: string | null;
  department?: string | null;
  title?: string | null;
  gradingCompany?: string | null;
  /** Seller marked the listing as a bulk lot: never the single-card envelope rate. */
  bulkLot?: boolean;
}): ShipItemKind {
  const cat = (input.category || "").toLowerCase();
  const dept = (input.department || "").toLowerCase();
  const cardContext = isCardCategory(cat) && (!dept || dept === "collectibles" || dept === "trading_cards");
  const raw = ` ${(input.title || "").toLowerCase()} `;
  const t = cardContext && !/supplies|accessor/.test(cat) ? raw.replace(PROTECTED_CARD, " ") : raw;
  if (/supplies|accessor/.test(cat) || /\b(sleeves?|top ?loaders?|deck box|playmat|binder|card saver|penny sleeves?|storage box)\b/.test(t)) return cardContext || /supplies/.test(cat) ? "accessory" : "general";
  if (!cardContext) return "general";
  if (input.gradingCompany || /\b(psa|bgs|cgc|sgc|tag|beckett)\s*\d|\bslab(bed)?\b|\bgraded\b/.test(t)) return "graded_card";
  if (/\b(booster (box|pack|bundle)|etb|elite trainer|sealed|case|blister|tin|collection box|display|starter deck|structure deck|premium collection)\b/.test(t)) return "sealed";
  if (input.bulkLot || /\b(lot|bulk|bundle|binder collection|collection of|\d{2,}\s*(x\s*)?cards)\b/.test(t)) return "bulk_lot";
  return "single_card";
}

/** Typical packed size per item when the seller hasn't measured. */
export function defaultParcel(kind: ShipItemKind): Parcel {
  switch (kind) {
    case "single_card": return { weightOz: 0.2, lengthIn: 6, widthIn: 4, heightIn: 0.1 };
    case "graded_card": return { weightOz: 4, lengthIn: 7, widthIn: 5, heightIn: 1 };
    case "sealed": return { weightOz: 24, lengthIn: 10, widthIn: 7, heightIn: 4 };
    case "bulk_lot": return { weightOz: 16, lengthIn: 8, widthIn: 6, heightIn: 4 };
    case "accessory": return { weightOz: 6, lengthIn: 9, widthIn: 6, heightIn: 2 };
    case "general": return { weightOz: 16, lengthIn: 10, widthIn: 8, heightIn: 4 };
  }
}

/** Domestic parcel estimate in cents, used when no live carrier quote exists. */
export function estimateParcelCents(weightOz: number): number {
  const oz = Math.max(1, weightOz);
  if (oz <= 4) return 475;
  if (oz <= 16) return Math.round(475 + (oz - 4) * 35);
  return Math.round(895 + (oz - 16) * 30);
}

/**
 * Letter-mail charge for cards in an envelope: $0.80 for the first ounce (1–2 top-loaded cards) + 29¢ per extra ounce.
 * The non-machinable surcharge is added only when the finished envelope is stiff; a top loader alone never adds it.
 */
export function envelopeCents(weightOz: number, nonmachinable = false): number {
  // Letters are priced by the ounce up to 3 oz, then one last step to 3.5 oz.
  const steps = weightOz > 3 ? 3 : Math.max(0, Math.ceil(weightOz) - 1);
  return CARD_START_CENTS + LETTER_EXTRA_OZ_CENTS * steps + (nonmachinable ? NONMACHINABLE_SURCHARGE_CENTS : 0);
}

/** Seller's shipping choice for a listing. "carrier" = buyer pays the live carrier rate. */
export type SellerShipMode = "carrier" | "recommended" | "free" | "flat";
export type ShipLine = { kind: ShipItemKind; quantity: number; valueCents: number; parcel?: Partial<Parcel> | null; mode?: SellerShipMode; flatCents?: number; cardShip?: CardShipOption;
  /** The seller said the packed envelope for this card is stiff: letter postage then carries the non-machinable surcharge. */
  envelopeStiff?: boolean };

/** Largest package a domestic carrier takes: 70 lb, 108" length + girth. */
export const MAX_PACKAGE_OZ = 1120;
export const MAX_LENGTH_PLUS_GIRTH_IN = 108;

/** Older listings have no stored mode: a positive price meant the seller's own price. */
export function resolveShipMode(mode: unknown, shippingPriceCents: number): SellerShipMode {
  if (mode === "carrier" || mode === "recommended" || mode === "free" || mode === "flat") return mode;
  return shippingPriceCents > 0 ? "flat" : "carrier";
}

export type ShippingQuote = {
  rule: "cards_free" | "cards_start" | "package";
  packaging: "envelope" | "bubble" | "box";
  tracked: boolean;
  /** True only for an envelope the seller declared stiff. Never set just because a card is in a top loader. */
  nonmachinable: boolean;
  buyerCents: number;
  postageCents: number;
  sellerAbsorbsCents: number;
  packages: number;
  cardCount: number;
  valueCents: number;
  parcel: Parcel;
};

function combineParcel(lines: ShipLine[]): Parcel {
  let weightOz = 0, lengthIn = 0, widthIn = 0, heightIn = 0;
  for (const l of lines) {
    const d = defaultParcel(l.kind);
    const p = { ...d, ...Object.fromEntries(Object.entries(l.parcel ?? {}).filter(([, v]) => typeof v === "number" && v > 0)) } as Parcel;
    const q = Math.max(1, Math.floor(l.quantity));
    weightOz += p.weightOz * q;
    lengthIn = Math.max(lengthIn, p.lengthIn);
    widthIn = Math.max(widthIn, p.widthIn);
    heightIn += p.heightIn * q;
  }
  return { weightOz: Math.round((weightOz + 1) * 10) / 10, lengthIn, widthIn, heightIn: Math.min(Math.max(heightIn, 0.25), 36) };
}

/**
 * Combined shipping for everything one buyer gets from one seller in one package.
 * carrierCents: live carrier quote for the package when known.
 * sellerFlatCents: the seller's own shipping price (only ever raises a paid-shipping charge).
 */
export function quoteShipping(lines: ShipLine[], opts: { carrierCents?: number | null; sellerFlatCents?: number | null; forceTracked?: boolean } = {}): ShippingQuote {
  const valueCents = lines.reduce((a, l) => a + Math.max(0, Math.round(l.valueCents)), 0);
  const cardCount = lines.filter((l) => l.kind === "single_card").reduce((a, l) => a + Math.max(1, Math.floor(l.quantity)), 0);
  const onlyCards = lines.length > 0 && lines.every((l) => l.kind === "single_card");
  const carrier = opts.carrierCents != null && opts.carrierCents > 0 ? Math.round(opts.carrierCents) : null;

  if (onlyCards) {
    const pkg = cardPackage(lines, carrier, opts.forceTracked);
    // Free-shipping cards ride along: the buyer pays only what the paid cards would cost alone.
    const paid = lines.filter((l) => l.cardShip !== "free");
    const buyerCents = paid.length === lines.length ? pkg.postageCents : paid.length ? cardPackage(paid, carrier, opts.forceTracked).postageCents : 0;
    return {
      rule: buyerCents > 0 ? "cards_start" : "cards_free", packaging: pkg.useEnvelope ? "envelope" : "bubble", tracked: !pkg.useEnvelope, nonmachinable: pkg.nonmachinable,
      buyerCents, postageCents: pkg.postageCents, sellerAbsorbsCents: Math.max(0, pkg.postageCents - buyerCents),
      packages: 1, cardCount, valueCents, parcel: pkg.parcel,
    };
  }

  const parcel = combineParcel(lines);
  const packages = packageCount(parcel);
  const perPackageOz = parcel.weightOz / packages;
  const postageCents = carrier ?? estimateParcelCents(perPackageOz) * packages;
  const small = packages === 1 && parcel.weightOz <= 13 && parcel.heightIn <= 2 && parcel.lengthIn <= 10;
  const buyerCents = sellerChargeCents(lines, postageCents, opts.sellerFlatCents);
  return { rule: "package", packaging: small ? "bubble" : "box", tracked: true, nonmachinable: false, buyerCents, postageCents, sellerAbsorbsCents: Math.max(0, postageCents - buyerCents), packages, cardCount, valueCents, parcel };
}

/** One package of raw cards: a letter envelope under $20, 3.5 oz and 1/4 inch, otherwise a tracked bubble mailer. */
function cardPackage(lines: ShipLine[], carrier: number | null, forceTracked = false): { useEnvelope: boolean; nonmachinable: boolean; parcel: Parcel; postageCents: number } {
  const count = lines.reduce((a, l) => a + Math.max(1, Math.floor(l.quantity)), 0);
  const value = lines.reduce((a, l) => a + Math.max(0, Math.round(l.valueCents)), 0);
  const est = envelopeEstimate(count);
  const envelopeOz = est.weightOz;
  const useEnvelope = !forceTracked && !lines.some((l) => l.cardShip === "tracked") && value < CARD_TRACKED_VALUE_CENTS && fitsLetterEnvelope(count);
  const nonmachinable = useEnvelope && lines.some((l) => l.envelopeStiff === true);
  const parcel: Parcel = useEnvelope
    ? { weightOz: envelopeOz, lengthIn: est.lengthIn, widthIn: est.heightIn, heightIn: est.thicknessIn }
    : { weightOz: Math.round((1.5 + TOPLOADED_CARD_OZ * count) * 10) / 10, lengthIn: 7, widthIn: 5, heightIn: 1 };
  const postageCents = Math.max(CARD_START_CENTS, useEnvelope ? envelopeCents(envelopeOz, nonmachinable) : (carrier ?? estimateParcelCents(parcel.weightOz)));
  return { useEnvelope, nonmachinable, parcel, postageCents };
}

/** How many physical packages a combined shipment needs (weight and size limits). */
export function packageCount(p: Parcel): number {
  const byWeight = Math.ceil(p.weightOz / MAX_PACKAGE_OZ);
  const girth = 2 * (p.widthIn + p.heightIn);
  const bySize = Math.ceil((p.lengthIn + girth) / MAX_LENGTH_PLUS_GIRTH_IN);
  return Math.max(1, byWeight, bySize);
}

/**
 * The seller decides the buyer's shipping charge. Any carrier-rate item makes the
 * buyer pay the package postage; otherwise the highest seller price in the package
 * applies once (free = 0). A shortfall is the seller's, never the platform's.
 */
function sellerChargeCents(lines: ShipLine[], postageCents: number, legacyFlatCents?: number | null): number {
  const withMode = lines.some((l) => l.mode);
  if (!withMode) return Math.max(postageCents, Math.round(legacyFlatCents ?? 0));
  if (lines.some((l) => !l.mode || l.mode === "carrier")) return postageCents;
  return Math.max(0, ...lines.map((l) => (l.mode === "free" ? 0 : Math.max(0, Math.round(l.flatCents ?? 0)))));
}

/** For orders charged one at a time (live wins): what this order adds to the combined package. */
export function incrementalShippingCents(totalCents: number, alreadyChargedCents: number): number {
  return Math.max(0, Math.round(totalCents) - Math.max(0, Math.round(alreadyChargedCents)));
}

export function shippingRuleLabel(q: Pick<ShippingQuote, "rule" | "packaging" | "tracked"> & { packages?: number; nonmachinable?: boolean }): string {
  if ((q.packages ?? 1) > 1) return `Ships in ${q.packages} packages · carrier rate per package`;
  const pack = q.packaging === "envelope" ? "envelope" : q.packaging === "bubble" ? "tracked bubble mailer" : "tracked box";
  if (q.rule === "cards_free") return `Free shipping from this seller · ${pack}`;
  if (q.rule === "cards_start") return q.packaging === "envelope" ? (q.nonmachinable ? "Card shipping · stiff envelope, hand-sorted by USPS" : "Card shipping from $0.80 · top loader in an envelope") : `Tracked card shipping · ${pack}`;
  return `Real carrier rate for this package · ${pack}`;
}
