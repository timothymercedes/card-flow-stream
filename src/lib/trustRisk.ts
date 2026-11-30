/**
 * Trust & Safety risk scoring (pure). Staff-only: never import into member-facing UI.
 * Score 0–100: low < 30, medium 30–69, high >= 70. Signals fade with age so
 * legitimate users recover, and positive history lowers the score.
 */
export type RiskTier = "low" | "medium" | "high";
export type RiskSignal = { kind: string; weight: number; at: string };
export type RiskInput = {
  signals: RiskSignal[];
  verified?: boolean;
  phoneVerified?: boolean;
  deliveredOrders?: number;
  accountAgeDays?: number;
  now?: number;
};

const HALF_LIFE_DAYS = 45;

/** Weight decays by half every 45 days; anything older than a year is ignored. */
export function decayedWeight(weight: number, at: string, now = Date.now()): number {
  const ageDays = Math.max(0, (now - Date.parse(at)) / 86_400_000);
  if (!Number.isFinite(ageDays) || ageDays > 365) return 0;
  return weight * Math.pow(0.5, ageDays / HALF_LIFE_DAYS);
}

export function riskTier(score: number): RiskTier {
  if (score >= 70) return "high";
  if (score >= 30) return "medium";
  return "low";
}

export function riskScore(input: RiskInput): { score: number; tier: RiskTier; factors: Record<string, number> } {
  const now = input.now ?? Date.now();
  const factors: Record<string, number> = {};
  let raw = 0;
  for (const s of input.signals) {
    const w = decayedWeight(s.weight, s.at, now);
    if (w <= 0) continue;
    raw += w;
    factors[s.kind] = Math.round(((factors[s.kind] ?? 0) + w) * 10) / 10;
  }
  // Positive history: verification and real deliveries reduce risk, never below 0.
  let credit = 0;
  if (input.verified) credit += 10;
  if (input.phoneVerified) credit += 5;
  credit += Math.min(15, Math.floor((input.deliveredOrders ?? 0) / 5) * 3);
  // A brand-new account alone never adds risk; it only removes the age credit.
  if ((input.accountAgeDays ?? 0) >= 90) credit += 5;
  const score = Math.max(0, Math.min(100, Math.round(raw - credit)));
  return { score, tier: riskTier(score), factors };
}

/** Automatic action allowed for a score: only temporary review holds, never bans. */
export function automaticAction(score: number): "none" | "review" | "temporary_hold" {
  if (score >= 85) return "temporary_hold";
  if (score >= 70) return "review";
  return "none";
}

/** Signal weights by source. Kept server/staff side so members never see the rules. */
export const SIGNAL_WEIGHTS = {
  fraud_flag_high: 30,
  fraud_flag_medium: 15,
  fraud_flag_low: 6,
  account_hold: 20,
  restriction: 12,
  report_against_open: 6,
  report_against_upheld: 15,
  dispute_against: 10,
  suspension: 25,
  offer_abuse: 4,
} as const;

/** Classify a search term for the staff Users search. */
export function classifySearch(term: string): { kind: "order" | "date" | "id" | "username"; value: string } {
  const t = term.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(Date.parse(t))) return { kind: "date", value: t };
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t)) return { kind: "id", value: t.toLowerCase() };
  if (/^(pb|bzr)[-\s]?/i.test(t) || /^#?\d{4,}$/.test(t)) return { kind: "order", value: t.replace(/^#/, "").toUpperCase() };
  return { kind: "username", value: t.replace(/^@+/, "") };
}
