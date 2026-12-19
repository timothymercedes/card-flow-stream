// PullBid Smart Shipping: package presets and seller shipping profiles. Pure and client-safe.
// One rule set for Marketplace, Live, PB Store, PB Trade and the Seller Hub. PB Bazaar is supplier-managed and
// Local Pickup never has a shipping charge; both are refused here instead of being priced.
// No package price is written in this file: a package is priced by the live carrier rate or by the seller's own
// saved price. The only fixed amount is the Owner's letter-envelope rule for raw cards (shippingRules.ts).
import { CARD_TRACKED_VALUE_CENTS, type Parcel } from "./shippingRules";

export const PACKAGE_KEYS = ["envelope", "small", "medium", "large", "oversized"] as const;
export type PackageKey = (typeof PACKAGE_KEYS)[number];
export type PackagePreset = {
  key: PackageKey; label: string; holds: string; tracked: boolean;
  /** Largest shipment this preset may be used for. */
  maxWeightOz: number; maxLengthIn: number; maxWidthIn: number; maxHeightIn: number;
  /** Starting estimate of the packed parcel, used to ask the carrier for a rate; the seller may correct it. */
  parcel: Parcel;
  /** Carrier services a label for this preset may use. */
  services: string;
};
export const PACKAGE_PRESETS: Record<PackageKey, PackagePreset> = {
  envelope: { key: "envelope", label: "Envelope", holds: "Raw cards in top loaders, under $20 in total, up to 3.5 oz and 1/4 inch thick", tracked: false, maxWeightOz: 3.5, maxLengthIn: 11.5, maxWidthIn: 6.125, maxHeightIn: 0.25, parcel: { weightOz: 1, lengthIn: 6, widthIn: 4, heightIn: 0.25 }, services: "USPS letter mail, no tracking" },
  small: { key: "small", label: "Small package", holds: "Slabs, card lots, small accessories — up to 1 lb", tracked: true, maxWeightOz: 16, maxLengthIn: 10, maxWidthIn: 7, maxHeightIn: 2, parcel: { weightOz: 6, lengthIn: 9, widthIn: 6, heightIn: 1 }, services: "Tracked ground or faster" },
  medium: { key: "medium", label: "Medium package", holds: "Booster boxes, clothing, bulk card lots — up to 5 lb", tracked: true, maxWeightOz: 80, maxLengthIn: 14, maxWidthIn: 10, maxHeightIn: 6, parcel: { weightOz: 32, lengthIn: 12, widthIn: 9, heightIn: 4 }, services: "Tracked ground or faster" },
  large: { key: "large", label: "Large package", holds: "Sneakers, electronics, cases — up to 20 lb", tracked: true, maxWeightOz: 320, maxLengthIn: 20, maxWidthIn: 16, maxHeightIn: 12, parcel: { weightOz: 96, lengthIn: 16, widthIn: 12, heightIn: 8 }, services: "Tracked ground or faster" },
  oversized: { key: "oversized", label: "Oversized or special handling", holds: "Anything bigger or fragile — up to 70 lb; the seller confirms the size", tracked: true, maxWeightOz: 1120, maxLengthIn: 48, maxWidthIn: 30, maxHeightIn: 30, parcel: { weightOz: 320, lengthIn: 24, widthIn: 18, heightIn: 14 }, services: "Tracked carrier rate for the real size and weight" },
};
export const isPackageKey = (v: unknown): v is PackageKey => typeof v === "string" && (PACKAGE_KEYS as readonly string[]).includes(v);

export type ShipContext = {
  /** Total merchandise value of the package, in cents. */
  valueCents: number;
  /** True only when every item is a raw trading card (no slabs, sealed, lots or other goods). */
  onlyRawCards: boolean;
  weightOz?: number | null;
  /** A bulk lot is always a package, however little it sold for. */
  bulkLot?: boolean;
};
/** The letter envelope is only for letter-sized raw cards under $20 that meet the carrier's limits. */
export function envelopeAllowed(c: ShipContext): boolean {
  if (!c.onlyRawCards || c.bulkLot) return false;
  if (!(c.valueCents < CARD_TRACKED_VALUE_CENTS)) return false;
  return c.weightOz == null || (c.weightOz > 0 && c.weightOz <= PACKAGE_PRESETS.envelope.maxWeightOz);
}
/** The smallest tracked preset that takes this weight; oversized when nothing smaller does. */
export function packageForWeight(weightOz: number): Exclude<PackageKey, "envelope"> {
  for (const k of ["small", "medium", "large"] as const) if (weightOz <= PACKAGE_PRESETS[k].maxWeightOz) return k;
  return "oversized";
}
/**
 * The package actually used. A seller's choice never overrides the protection rules: an envelope that is not
 * allowed becomes the smallest tracked package, and a package too small for the weight moves up.
 */
export function enforcePackage(chosen: PackageKey, c: ShipContext): { key: PackageKey; changed: boolean; reason: string | null } {
  if (chosen === "envelope" && !envelopeAllowed(c)) {
    const key = c.weightOz && c.weightOz > 0 ? packageForWeight(c.weightOz) : "small";
    const reason = !c.onlyRawCards || c.bulkLot ? "Envelopes are only for raw cards in top loaders." : !(c.valueCents < CARD_TRACKED_VALUE_CENTS) ? "Orders of $20 or more ship tracked." : "This is too heavy for a letter envelope.";
    return { key, changed: true, reason };
  }
  if (chosen !== "envelope" && c.weightOz && c.weightOz > PACKAGE_PRESETS[chosen].maxWeightOz) {
    return { key: packageForWeight(c.weightOz), changed: true, reason: `This weighs more than a ${PACKAGE_PRESETS[chosen].label.toLowerCase()} takes.` };
  }
  return { key: chosen, changed: false, reason: null };
}

// ---- Seller shipping profiles ------------------------------------------------------------------------------
export const PROFILE_LIMIT = 20;
export const PROFILE_PRICING = ["calculated", "flat", "free"] as const;
export type ProfilePricing = (typeof PROFILE_PRICING)[number];
export const PROFILE_CARRIERS = ["USPS", "UPS", "FedEx"] as const;
export type ShippingProfile = {
  id: string; name: string; description: string; packageKey: PackageKey;
  /** The seller's own estimate of the packed parcel; null uses the preset's. */
  weightOz: number | null; lengthIn: number | null; widthIn: number | null; heightIn: number | null;
  pricing: ProfilePricing;
  /** Seller's own price for the first item (flat pricing only). */
  flatCents: number | null;
  /** Flat pricing: what each further item in the same package adds. Null charges nothing more. */
  additionalItemCents: number | null;
  /** Buyer's spend with this seller at or above this ships free; the seller pays the postage. */
  freeOverCents: number | null;
  /** Seller-funded percentage off the buyer's shipping until endsAt (null = no end). */
  promoPercent: number | null; promoEndsAt: string | null; promoLabel: string | null;
  combine: boolean; expedited: boolean;
  /** Days to hand the package to the carrier; never longer than PullBid Live's fulfillment deadline. */
  handlingDays: number;
  carriers: string[]; international: boolean;
};
export const MAX_HANDLING_DAYS = 3;
export const MAX_FLAT_CENTS = 50000;

const int = (v: unknown, min: number, max: number): number | null => { const n = Number(v); return v != null && v !== "" && Number.isInteger(n) && n >= min && n <= max ? n : null; };
const num = (v: unknown, max: number): number | null => { const n = Number(v); return v != null && v !== "" && Number.isFinite(n) && n > 0 && n <= max ? Math.round(n * 100) / 100 : null; };
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Clean profile, or null with nothing guessed when a value is unusable. */
export function normalizeProfile(raw: Record<string, unknown> | null | undefined): ShippingProfile | null {
  if (!raw) return null;
  const id = text(raw["id"], 64), name = text(raw["name"], 60);
  const pricing = raw["pricing"];
  if (!id || !name || !isPackageKey(raw["packageKey"]) || !(PROFILE_PRICING as readonly unknown[]).includes(pricing)) return null;
  const p = PACKAGE_PRESETS[raw["packageKey"]];
  const flatCents = int(raw["flatCents"], 0, MAX_FLAT_CENTS);
  if (pricing === "flat" && flatCents == null) return null;
  const endsAt = typeof raw["promoEndsAt"] === "string" && Number.isFinite(Date.parse(raw["promoEndsAt"])) ? new Date(raw["promoEndsAt"]).toISOString() : null;
  const promoPercent = int(raw["promoPercent"], 1, 100);
  const carriers = Array.isArray(raw["carriers"]) ? (PROFILE_CARRIERS as readonly string[]).filter((c) => (raw["carriers"] as unknown[]).includes(c)) : [];
  return {
    id, name, description: text(raw["description"], 200), packageKey: p.key,
    weightOz: num(raw["weightOz"], p.maxWeightOz), lengthIn: num(raw["lengthIn"], p.maxLengthIn), widthIn: num(raw["widthIn"], p.maxWidthIn), heightIn: num(raw["heightIn"], p.maxHeightIn),
    pricing: pricing as ProfilePricing, flatCents: pricing === "flat" ? flatCents : null,
    additionalItemCents: pricing === "flat" ? int(raw["additionalItemCents"], 0, MAX_FLAT_CENTS) : null,
    freeOverCents: pricing === "free" ? null : int(raw["freeOverCents"], 1, 100_000_00),
    promoPercent: pricing === "free" ? null : promoPercent, promoEndsAt: promoPercent ? endsAt : null, promoLabel: promoPercent ? text(raw["promoLabel"], 40) || null : null,
    combine: raw["combine"] !== false, expedited: raw["expedited"] !== false,
    handlingDays: int(raw["handlingDays"], 1, MAX_HANDLING_DAYS) ?? MAX_HANDLING_DAYS,
    carriers, international: raw["international"] === true,
  };
}
export function normalizeProfiles(raw: unknown): ShippingProfile[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>(), out: ShippingProfile[] = [];
  for (const r of raw) { const p = normalizeProfile(r as Record<string, unknown>); if (p && !seen.has(p.id)) { seen.add(p.id); out.push(p); } if (out.length >= PROFILE_LIMIT) break; }
  return out;
}
export function profileParcel(p: ShippingProfile): Parcel {
  const d = PACKAGE_PRESETS[p.packageKey].parcel;
  return { weightOz: p.weightOz ?? d.weightOz, lengthIn: p.lengthIn ?? d.lengthIn, widthIn: p.widthIn ?? d.widthIn, heightIn: p.heightIn ?? d.heightIn };
}
export function duplicateProfile(p: ShippingProfile, id: string, names: readonly string[]): ShippingProfile {
  let name = `${p.name} copy`.slice(0, 60), n = 2;
  while (names.includes(name)) name = `${p.name} copy ${n++}`.slice(0, 60);
  return { ...p, id, name };
}

/** Where profiles are assigned. The most specific assignment wins: live show, product, category, store default. */
export type ProfileAssignments = { storeDefault: string | null; categories: Record<string, string> };
export function normalizeAssignments(raw: unknown, ids: readonly string[]): ProfileAssignments {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const cats: Record<string, string> = {};
  const c = (r["categories"] && typeof r["categories"] === "object" ? r["categories"] : {}) as Record<string, unknown>;
  for (const [k, v] of Object.entries(c)) if (typeof v === "string" && ids.includes(v) && k.length <= 60) cats[k] = v;
  const d = r["storeDefault"];
  return { storeDefault: typeof d === "string" && ids.includes(d) ? d : null, categories: cats };
}
export function resolveProfile(profiles: readonly ShippingProfile[], a: ProfileAssignments, pick: { showProfileId?: string | null; productProfileId?: string | null; category?: string | null }): ShippingProfile | null {
  const find = (id: string | null | undefined) => (id ? profiles.find((p) => p.id === id) ?? null : null);
  return find(pick.showProfileId) ?? find(pick.productProfileId) ?? find(pick.category ? a.categories[pick.category] : null) ?? find(a.storeDefault);
}

export type ShippingFunder = "buyer" | "seller";
export type ProfileCharge = {
  /** What the buyer pays; null while a calculated profile still waits for the carrier's rate. */
  buyerCents: number | null;
  /** What the seller gives up or pays for this shipment through their own free shipping, threshold or promotion. */
  sellerFundedCents: number | null;
  funder: ShippingFunder; needsCarrierRate: boolean;
  /** Plain reason shown to buyer and seller, naming who pays for a discount. */
  note: string;
};
const promoOn = (p: ShippingProfile, nowMs: number) => !!p.promoPercent && (!p.promoEndsAt || Date.parse(p.promoEndsAt) > nowMs);
/**
 * The buyer's shipping for one package under a profile. A seller discount never moves a cost to PullBid Live or to
 * the buyer: free shipping, a reached spending threshold and a promotion are all paid by the seller.
 */
export function profileCharge(p: ShippingProfile, c: { carrierCents: number | null; itemCount: number; spendCents: number; nowMs: number }): ProfileCharge {
  const items = Math.max(1, Math.floor(c.itemCount));
  const carrier = c.carrierCents != null && c.carrierCents > 0 ? Math.round(c.carrierCents) : null;
  if (p.pricing === "free") return { buyerCents: 0, sellerFundedCents: carrier, funder: "seller", needsCarrierRate: false, note: "Free shipping — paid by the seller" };
  if (p.freeOverCents != null && c.spendCents >= p.freeOverCents) return { buyerCents: 0, sellerFundedCents: carrier, funder: "seller", needsCarrierRate: false, note: `Free shipping over $${(p.freeOverCents / 100).toFixed(2)} — paid by the seller` };
  const full = p.pricing === "flat" ? (p.flatCents ?? 0) + (p.additionalItemCents ?? 0) * (items - 1) : carrier;
  if (full == null) return { buyerCents: null, sellerFundedCents: null, funder: "buyer", needsCarrierRate: true, note: "Carrier rate for this package, confirmed before you pay" };
  if (promoOn(p, c.nowMs)) {
    const off = Math.floor((full * (p.promoPercent ?? 0)) / 100);
    return { buyerCents: full - off, sellerFundedCents: off, funder: off >= full ? "seller" : "buyer", needsCarrierRate: false, note: `${p.promoLabel || "Shipping promotion"}: ${p.promoPercent}% off shipping — paid by the seller` };
  }
  return { buyerCents: full, sellerFundedCents: 0, funder: "buyer", needsCarrierRate: false, note: p.pricing === "flat" ? (items > 1 ? "Seller's shipping price with the additional-item rate" : "Seller's shipping price") : "Carrier rate for this package" };
}

/** Divisions Smart Shipping prices. PB Bazaar keeps supplier shipping; Local Pickup has no shipping charge. */
export type ShipDivision = "marketplace" | "live" | "pb_store" | "trade" | "bazaar";
export function smartShippingApplies(division: ShipDivision, localPickup: boolean): { applies: boolean; reason: string | null } {
  if (localPickup) return { applies: false, reason: "Local Pickup has no shipping charge." };
  if (division === "bazaar") return { applies: false, reason: "PB Bazaar shipping is set by the supplier." };
  return { applies: true, reason: null };
}

// ---- Profiles at checkout ----------------------------------------------------------------------------------------
/**
 * The one profile a seller's package follows at checkout: every item must resolve to the same profile (its
 * department's, else the store default). A package whose items follow different profiles follows none, so a
 * promotion is never stretched over items it was not set for.
 */
export function packageProfile(profiles: readonly ShippingProfile[], a: ProfileAssignments, departments: readonly (string | null | undefined)[]): ShippingProfile | null {
  if (!departments.length) return null;
  const picks = departments.map((d) => resolveProfile(profiles, a, { category: d ?? null }));
  const first = picks[0] ?? null;
  return first && picks.every((p) => p?.id === first.id) ? first : null;
}
export type CheckoutDiscount = { profileId: string; kind: "free" | "free_over" | "promotion"; buyerCents: number; sellerFundedCents: number; note: string };
/**
 * What a seller's profile takes off the buyer's shipping at checkout. The price itself always comes from the shipping
 * rules and the listing's own choice; a profile can only lower it (free shipping, a reached spending threshold or a
 * running promotion), and whatever it takes off is paid by the seller, never by the buyer or PullBid Live.
 */
export function profileCheckoutDiscount(p: ShippingProfile, c: { baseCents: number; spendCents: number; nowMs: number }): CheckoutDiscount | null {
  const base = Math.round(c.baseCents);
  if (!Number.isSafeInteger(base) || base <= 0) return null;
  const charge = profileCharge({ ...p, pricing: p.pricing === "free" ? "free" : "calculated" }, { carrierCents: base, itemCount: 1, spendCents: c.spendCents, nowMs: c.nowMs });
  const buyerCents = charge.buyerCents;
  if (buyerCents == null || buyerCents >= base || buyerCents < 0) return null;
  const kind = p.pricing === "free" ? "free" : p.freeOverCents != null && c.spendCents >= p.freeOverCents ? "free_over" : "promotion";
  return { profileId: p.id, kind, buyerCents, sellerFundedCents: base - buyerCents, note: charge.note };
}
