// PullBid Live shipping rules (pure, client-safe).
// Individual raw trading cards: 1–2 cards ship free (seller absorbs postage);
// 3+ cards start at $0.80 and rise with weight/packaging/carrier cost.
// Card orders worth $20+ upgrade from an envelope to a tracked bubble mailer.
// Everything else (slabs, sealed, bulk, accessories, general merchandise)
// pays the real package cost. Buyers never pay less than estimated postage
// on paid-shipping orders, so seller typos can't create shipping losses.
// PB Bazaar is supplier-managed and never uses these rules.

export type ShipItemKind = "single_card" | "graded_card" | "sealed" | "bulk_lot" | "accessory" | "general";
export type Parcel = { weightOz: number; lengthIn: number; widthIn: number; heightIn: number };

export const CARD_FREE_MAX_COUNT = 2;
export const CARD_START_CENTS = 80;
export const CARD_TRACKED_VALUE_CENTS = 2000;
const ENVELOPE_MAX_OZ = 3.5;

const CARD_CATEGORIES = new Set([
  "pokemon", "one_piece", "magic", "mtg", "yugioh", "dragon_ball", "lorcana",
  "digimon", "weiss", "sports", "baseball", "basketball", "football", "hockey",
  "soccer", "star_wars", "flesh_and_blood", "union_arena", "tcg", "trading_cards",
]);

export function isCardCategory(category?: string | null): boolean {
  return CARD_CATEGORIES.has((category || "").toLowerCase().trim());
}

export function classifyShipItem(input: {
  category?: string | null;
  department?: string | null;
  title?: string | null;
  gradingCompany?: string | null;
}): ShipItemKind {
  const t = ` ${(input.title || "").toLowerCase()} `;
  const cat = (input.category || "").toLowerCase();
  const dept = (input.department || "").toLowerCase();
  const cardContext = isCardCategory(cat) && (!dept || dept === "collectibles" || dept === "trading_cards");
  if (/supplies|accessor/.test(cat) || /\b(sleeves?|top ?loaders?|deck box|playmat|binder|card saver|penny sleeves?|storage box)\b/.test(t)) return cardContext || /supplies/.test(cat) ? "accessory" : "general";
  if (!cardContext) return "general";
  if (input.gradingCompany || /\b(psa|bgs|cgc|sgc|tag|beckett)\s*\d|\bslab(bed)?\b|\bgraded\b/.test(t)) return "graded_card";
  if (/\b(booster (box|pack|bundle)|etb|elite trainer|sealed|case|blister|tin|collection box|display|starter deck|structure deck|premium collection)\b/.test(t)) return "sealed";
  if (/\b(lot|bulk|bundle|binder collection|collection of|\d{2,}\s*(x\s*)?cards)\b/.test(t)) return "bulk_lot";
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

/** Letter-mail estimate for raw cards in an envelope: $0.80 + 29¢ per extra ounce. */
export function envelopeCents(weightOz: number): number {
  return CARD_START_CENTS + 29 * Math.max(0, Math.ceil(weightOz) - 1);
}

/** Seller's shipping choice for a listing. "carrier" = buyer pays the live carrier rate. */
export type SellerShipMode = "carrier" | "recommended" | "free" | "flat";
export type ShipLine = { kind: ShipItemKind; quantity: number; valueCents: number; parcel?: Partial<Parcel> | null; mode?: SellerShipMode; flatCents?: number };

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
export function quoteShipping(lines: ShipLine[], opts: { carrierCents?: number | null; sellerFlatCents?: number | null } = {}): ShippingQuote {
  const valueCents = lines.reduce((a, l) => a + Math.max(0, Math.round(l.valueCents)), 0);
  const cardCount = lines.filter((l) => l.kind === "single_card").reduce((a, l) => a + Math.max(1, Math.floor(l.quantity)), 0);
  const onlyCards = lines.length > 0 && lines.every((l) => l.kind === "single_card");
  const carrier = opts.carrierCents != null && opts.carrierCents > 0 ? Math.round(opts.carrierCents) : null;

  if (onlyCards) {
    const envelopeOz = 0.25 + 0.15 * cardCount;
    const useEnvelope = valueCents < CARD_TRACKED_VALUE_CENTS && envelopeOz <= ENVELOPE_MAX_OZ;
    const parcel: Parcel = useEnvelope
      ? { weightOz: Math.round(envelopeOz * 10) / 10, lengthIn: 6, widthIn: 4, heightIn: 0.25 }
      : { weightOz: Math.round((2 + 0.25 * cardCount) * 10) / 10, lengthIn: 7, widthIn: 5, heightIn: 1 };
    const postageCents = useEnvelope ? envelopeCents(envelopeOz) : (carrier ?? estimateParcelCents(parcel.weightOz));
    const packaging = useEnvelope ? "envelope" : "bubble";
    if (cardCount <= CARD_FREE_MAX_COUNT) {
      return { rule: "cards_free", packaging, tracked: !useEnvelope, buyerCents: 0, postageCents, sellerAbsorbsCents: postageCents, packages: 1, cardCount, valueCents, parcel };
    }
    const buyerCents = Math.max(CARD_START_CENTS, postageCents);
    return { rule: "cards_start", packaging, tracked: !useEnvelope, buyerCents, postageCents, sellerAbsorbsCents: 0, packages: 1, cardCount, valueCents, parcel };
  }

  const parcel = combineParcel(lines);
  const packages = packageCount(parcel);
  const perPackageOz = parcel.weightOz / packages;
  const postageCents = carrier ?? estimateParcelCents(perPackageOz) * packages;
  const small = packages === 1 && parcel.weightOz <= 13 && parcel.heightIn <= 2 && parcel.lengthIn <= 10;
  const buyerCents = sellerChargeCents(lines, postageCents, opts.sellerFlatCents);
  return { rule: "package", packaging: small ? "bubble" : "box", tracked: true, buyerCents, postageCents, sellerAbsorbsCents: Math.max(0, postageCents - buyerCents), packages, cardCount, valueCents, parcel };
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

export function shippingRuleLabel(q: Pick<ShippingQuote, "rule" | "packaging" | "tracked"> & { packages?: number }): string {
  if ((q.packages ?? 1) > 1) return `Ships in ${q.packages} packages · carrier rate per package`;
  const pack = q.packaging === "envelope" ? "envelope" : q.packaging === "bubble" ? "tracked bubble mailer" : "tracked box";
  if (q.rule === "cards_free") return `Free shipping on 1–2 cards · ${pack}`;
  if (q.rule === "cards_start") return `Card shipping from $0.80 · ${pack}`;
  return `Real carrier rate for this package · ${pack}`;
}
