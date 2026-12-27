// The package a trader ships their side of a PB Trade in, worked out from the items themselves so the
// carrier price can be shown without anything being typed. Trades always ship tracked, so never a letter envelope.
import { LABEL_PACKAGES, itemKind, packageMeasure, recommendPackage, type LabelPackageKey, type Measure, type PackItem } from "./labelPackaging";
import { defaultParcel } from "./shippingRules";

export type TradeShipItem = { category?: string | null; name?: string | null; grader?: string | null; isGraded?: boolean | null; isSealed?: boolean | null };
export type TradeParcel = { packageKey: LabelPackageKey; measure: Measure; ready: boolean };

const TRACKED_ONLY = { enabled: false, maxValueUsd: 0 };
const pack = (i: TradeShipItem): PackItem => ({
  category: i.category ?? null,
  title: `${i.name ?? ""}${i.isSealed ? " sealed" : ""}`,
  gradingCompany: i.isGraded ? i.grader || "graded" : null,
});

/**
 * `ready` is true only when every measurement is known. Items that are not cards have no typical weight, so the
 * weight is left empty and the trader weighs the package: a guess would misprice the label.
 */
export function tradeParcel(items: TradeShipItem[]): TradeParcel | null {
  if (!items.length) return null;
  const packed = items.map(pack), kinds = packed.map(itemKind);
  const first = packed[0]!;
  if (kinds.every((k) => k === kinds[0])) {
    const one = { ...first, quantity: items.length };
    const packageKey = recommendPackage(one, TRACKED_ONLY);
    const { measure, source } = packageMeasure(packageKey, one);
    return { packageKey, measure, ready: source !== "missing" };
  }
  // Different kinds of item in one package: a box when anything bulky is inside, otherwise a padded mailer.
  const general = kinds.includes("general");
  const typical = kinds.reduce((sum, k) => sum + defaultParcel(k).weightOz, 0);
  const packageKey: LabelPackageKey = general || kinds.some((k) => k === "sealed" || k === "bulk_lot") ? (typical > 72 ? "medium_box" : "small_box") : typical > 12 ? "small_box" : "padded_mailer";
  const p = LABEL_PACKAGES[packageKey];
  const measure: Measure = { weightOz: general ? null : Math.round((typical + p.tareOz) * 10) / 10, lengthIn: p.lengthIn, widthIn: p.widthIn, heightIn: p.heightIn };
  return { packageKey, measure, ready: !general };
}
