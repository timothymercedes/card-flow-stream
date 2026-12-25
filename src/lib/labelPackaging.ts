// Packaging for a seller's shipping label, for every kind of merchandise. The package is suggested from the
// product (kind, quantity, saved size and weight) and the seller confirms or corrects it; nothing here is
// specific to trading cards except the letter envelope, which is offered only for products that may use it.
import { classifyShipItem, defaultParcel, fitsLetterEnvelope, type ShipItemKind } from "./shippingRules";

export const LABEL_PACKAGE_KEYS = ["envelope", "padded_mailer", "poly_mailer", "small_box", "medium_box", "large_box", "custom"] as const;
export type LabelPackageKey = (typeof LABEL_PACKAGE_KEYS)[number];
export type LabelPackage = { key: LabelPackageKey; label: string; holds: string; lengthIn: number | null; widthIn: number | null; heightIn: number | null; tareOz: number; maxOz: number };

export const LABEL_PACKAGES: Record<LabelPackageKey, LabelPackage> = {
  envelope: { key: "envelope", label: "Letter envelope", holds: "Flat, light items · no tracking", lengthIn: null, widthIn: null, heightIn: null, tareOz: 0, maxOz: 3.5 },
  padded_mailer: { key: "padded_mailer", label: "Padded mailer", holds: "Small or fragile flat items", lengthIn: 9, widthIn: 6, heightIn: 1, tareOz: 1, maxOz: 16 },
  poly_mailer: { key: "poly_mailer", label: "Poly mailer", holds: "Clothing and soft goods", lengthIn: 12, widthIn: 10, heightIn: 2, tareOz: 1, maxOz: 48 },
  small_box: { key: "small_box", label: "Small box", holds: "Up to about 8 × 6 × 4 in", lengthIn: 8, widthIn: 6, heightIn: 4, tareOz: 4, maxOz: 80 },
  medium_box: { key: "medium_box", label: "Medium box", holds: "Up to about 12 × 10 × 6 in", lengthIn: 12, widthIn: 10, heightIn: 6, tareOz: 8, maxOz: 320 },
  large_box: { key: "large_box", label: "Large box", holds: "Up to about 18 × 14 × 10 in", lengthIn: 18, widthIn: 14, heightIn: 10, tareOz: 16, maxOz: 800 },
  custom: { key: "custom", label: "Custom packaging", holds: "Enter your own size and weight", lengthIn: null, widthIn: null, heightIn: null, tareOz: 0, maxOz: 1120 },
};

/** What is known about the product in one order. Every measurement is per single item and may be missing. */
export type PackItem = {
  category?: string | null; department?: string | null; title?: string | null; gradingCompany?: string | null; bulkLot?: boolean;
  quantity?: number | null; valueUsd?: number | null;
  /** The shipping method recorded at checkout was a letter envelope (a Live win carries no listing to classify). */
  checkoutEnvelope?: boolean;
  weightOz?: number | null; lengthIn?: number | null; widthIn?: number | null; heightIn?: number | null;
};
export type Measure = { weightOz: number | null; lengthIn: number | null; widthIn: number | null; heightIn: number | null };
export type MeasureSource = "confirmed" | "listing" | "typical" | "missing";

const pos = (v: unknown): number | null => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
const qty = (i: PackItem) => Math.max(1, Math.floor(Number(i.quantity ?? 1)) || 1);
export const itemKind = (i: PackItem): ShipItemKind => classifyShipItem({ category: i.category, department: i.department, title: i.title, gradingCompany: i.gradingCompany, ...(i.bulkLot ? { bulkLot: true } : {}) });

/** The letter envelope is a card-only option: raw single cards, within the seller's own value limit, that still make a letter. */
export function envelopeOffered(i: PackItem, seller: { enabled: boolean; maxValueUsd: number }): boolean {
  return seller.enabled && (itemKind(i) === "single_card" || (!!i.checkoutEnvelope && itemKind(i) === "general" && !i.category)) && Number(i.valueUsd ?? 0) <= seller.maxValueUsd && fitsLetterEnvelope(qty(i));
}
/** The packages a seller may pick for this order, in display order. */
export function packagesFor(i: PackItem, seller: { enabled: boolean; maxValueUsd: number }): LabelPackageKey[] {
  return LABEL_PACKAGE_KEYS.filter((k) => k !== "envelope" || envelopeOffered(i, seller));
}

const fits = (p: LabelPackage, dims: number[], oz: number | null) => {
  if (p.lengthIn == null || p.widthIn == null || p.heightIn == null) return false;
  const box = [p.lengthIn, p.widthIn, p.heightIn].sort((a, b) => b - a), it = [...dims].sort((a, b) => b - a);
  return it.every((d, n) => d <= box[n]!) && (oz == null || oz + p.tareOz <= p.maxOz);
};
const BY_KIND: Record<ShipItemKind, LabelPackageKey> = { single_card: "padded_mailer", graded_card: "padded_mailer", sealed: "small_box", bulk_lot: "small_box", accessory: "padded_mailer", general: "small_box" };

/** The package suggested for this order: from the product's own size and weight when saved, otherwise from the kind of product. */
export function recommendPackage(i: PackItem, seller: { enabled: boolean; maxValueUsd: number }): LabelPackageKey {
  if (envelopeOffered(i, seller)) return "envelope";
  const n = qty(i), oz = pos(i.weightOz), l = pos(i.lengthIn), w = pos(i.widthIn), h = pos(i.heightIn);
  const total = oz != null ? oz * n : null;
  if (l && w && h) {
    // Several of the same item are stacked on their thinnest side.
    const d = [l, w, h].sort((a, b) => b - a); d[2] = d[2]! * n;
    const hit = (["padded_mailer", "poly_mailer", "small_box", "medium_box", "large_box"] as const).find((k) => fits(LABEL_PACKAGES[k], d, total));
    return hit ?? "custom";
  }
  if (total != null) return total <= 12 ? "padded_mailer" : total <= 72 ? "small_box" : total <= 300 ? "medium_box" : "large_box";
  return BY_KIND[itemKind(i)];
}

/**
 * The size and weight to quote for a package. A measurement the seller already confirmed for this order wins; then the
 * product's saved measurements; then, only for card products whose typical packed weight is well known, that typical
 * weight. General merchandise with no saved weight is left empty so the seller weighs it: a guess would misprice the label.
 */
export function packageMeasure(key: LabelPackageKey, i: PackItem, confirmed?: Partial<Measure> | null): { measure: Measure; source: MeasureSource } {
  const p = LABEL_PACKAGES[key], n = qty(i), kind = itemKind(i);
  const c = { weightOz: pos(confirmed?.weightOz), lengthIn: pos(confirmed?.lengthIn), widthIn: pos(confirmed?.widthIn), heightIn: pos(confirmed?.heightIn) };
  if (c.weightOz && c.lengthIn && c.widthIn && c.heightIn) return { measure: c, source: "confirmed" };
  const itemOz = pos(i.weightOz);
  const typical = kind !== "general" ? defaultParcel(kind).weightOz : null;
  const weightOz = itemOz != null ? Math.round((itemOz * n + p.tareOz) * 10) / 10 : typical != null ? Math.round((typical * n + p.tareOz) * 10) / 10 : null;
  const own = key === "custom";
  const measure: Measure = { weightOz, lengthIn: own ? pos(i.lengthIn) : p.lengthIn, widthIn: own ? pos(i.widthIn) : p.widthIn, heightIn: own ? (pos(i.heightIn) != null ? pos(i.heightIn)! * n : null) : p.heightIn };
  const complete = measure.weightOz && measure.lengthIn && measure.widthIn && measure.heightIn;
  return { measure, source: !complete ? "missing" : itemOz != null ? "listing" : "typical" };
}

const NAMES: Record<keyof Measure, string> = { weightOz: "packed weight (oz)", lengthIn: "length (in)", widthIn: "width (in)", heightIn: "height (in)" };
/** The measurements still needed before a price can be shown, in the seller's words. */
export function missingMeasures(m: Measure): string[] {
  return (Object.keys(NAMES) as (keyof Measure)[]).filter((k) => !(Number(m[k]) > 0)).map((k) => NAMES[k]);
}
