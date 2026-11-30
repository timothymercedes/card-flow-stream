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

/** A main photo already used by a different seller always needs a human look, whatever the AI said. */
export function applyDuplicateImage(r: ScreenResult): ScreenResult {
  return { verdict: r.verdict === "block" ? "block" : "review", riskScore: Math.max(r.riskScore, 60), categories: [...new Set([...r.categories, "duplicate_image"])], reasons: `${r.reasons} | main photo matches another seller's listing`.slice(0, 600) };
}

/** Mirrors the database tracking check so sellers get a friendly message before saving. */
export function isPlausibleTracking(raw: string): boolean {
  const t = raw.replace(/[\s-]/g, "").toUpperCase();
  if (t.length < 8 || t.length > 40 || !/^[A-Z0-9]+$/.test(t)) return false;
  if (/^(.)\1+$/.test(t)) return false;
  if ("01234567890123456789012345678901234567890".includes(t) || "98765432109876543210987654321098765432109".includes(t)) return false;
  return !/(TEST|FAKE|NONE|NULL|XXXX)/.test(t);
}
