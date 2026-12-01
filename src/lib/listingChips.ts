import { lotLabel } from "./bulkLots";

const CONDITION_LABELS: Record<string, string> = {
  NM: "Near Mint", LP: "Lightly Played", MP: "Moderately Played", HP: "Heavily Played", DMG: "Damaged",
};

export function conditionLabel(condition: string | null | undefined): string | null {
  const c = (condition ?? "").trim();
  if (!c) return null;
  return CONDITION_LABELS[c.toUpperCase()] ?? c;
}

type ChipSource = {
  condition?: string | null; tcg_set?: string | null;
  product_details?: Record<string, unknown> | null;
};

/** Short facts shown as chips on a listing: condition first, then what identifies the item. */
export function listingChips(l: ChipSource, max = 3): string[] {
  const pd = (l.product_details ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const grade = text(pd["grading_company"]) && text(pd["grade"]) ? `${text(pd["grading_company"])} ${text(pd["grade"])}` : null;
  const chips = [
    lotLabel(pd),
    conditionLabel(text(pd["condition"]) ?? l.condition),
    grade, text(pd["brand"]) ?? text(pd["make"]), text(pd["model"]), text(pd["year"]), text(l.tcg_set),
  ];
  const out: string[] = [];
  for (const c of chips) if (c && !out.includes(c)) out.push(c);
  return out.slice(0, max);
}
