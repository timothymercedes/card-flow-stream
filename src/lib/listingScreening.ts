/** Pure listing-screening decisions. Rule details stay server-side; sellers see only generic outcomes. */
export type ScreenVerdict = "allow" | "review" | "block" | "unchecked";
export type ScreenResult = { verdict: ScreenVerdict; riskScore: number; categories: string[]; reasons: string };

export const SCREEN_CATEGORIES = ["counterfeit", "prohibited_item", "scam_link", "off_platform_payment", "misleading", "adult", "weapons", "drugs", "hate", "none"] as const;

/** Normalise the model's JSON into a verdict; thresholds are the source of truth, not the model's own label. */
export function decideVerdict(raw: unknown): ScreenResult {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const score = Math.max(0, Math.min(100, Math.round(Number(r["risk_score"]) || 0)));
  const cats = Array.isArray(r["categories"]) ? (r["categories"] as unknown[]).map(String).filter((c) => (SCREEN_CATEGORIES as readonly string[]).includes(c) && c !== "none") : [];
  const reasons = String(r["reasons"] ?? "").slice(0, 600);
  const verdict: ScreenVerdict = score >= 85 ? "block" : score >= 50 ? "review" : "allow";
  return { verdict, riskScore: score, categories: cats, reasons };
}

/** A listing goes public only when screening allows it, or when screening could not run (never punish sellers for an outage). */
export function publishAfterScreen(v: ScreenVerdict): boolean {
  return v === "allow" || v === "unchecked";
}
