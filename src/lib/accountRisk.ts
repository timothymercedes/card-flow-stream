/** Account-security risk rules (pure). Signals raise review/challenge levels; none of them bans anyone. */
export type RiskLevel = "low" | "medium" | "high" | "critical";

export function riskLevel(score: number): RiskLevel {
  const s = Math.max(0, Math.min(100, Math.round(score)));
  return s >= 90 ? "critical" : s >= 70 ? "high" : s >= 30 ? "medium" : "low";
}

/** What the app may do automatically: never a ban, at most a temporary hold pending review. */
export function responseFor(level: RiskLevel): "none" | "step_up_verification" | "hold_financial_actions" | "temporary_hold_and_review" {
  return level === "critical" ? "temporary_hold_and_review" : level === "high" ? "hold_financial_actions" : level === "medium" ? "step_up_verification" : "none";
}

/** Great-circle distance in km. */
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Impossible travel: faster than ~900 km/h between two located logins, over 500 km apart. */
export function isImpossibleTravel(prev: { lat: number; lon: number; at: string }, next: { lat: number; lon: number; at: string }): boolean {
  const km = distanceKm(prev, next);
  const hours = Math.max(1 / 60, (new Date(next.at).getTime() - new Date(prev.at).getTime()) / 3_600_000);
  return km > 500 && km / hours > 900;
}

export type LinkEvidence = { sameDevice?: boolean; sameVerifiedPhone?: boolean; sameEmail?: boolean; samePayoutAccount?: boolean; sameNetwork?: boolean };

/**
 * Score how likely two accounts belong to one person. Shared network or device alone stays
 * below the review line, since families, shops and schools share them.
 */
export function linkScore(e: LinkEvidence): number {
  let s = 0;
  if (e.sameVerifiedPhone) s += 60;
  if (e.samePayoutAccount) s += 60;
  if (e.sameEmail) s += 50;
  if (e.sameDevice) s += 25;
  if (e.sameNetwork) s += 10;
  return Math.min(100, s);
}
export const LINK_REVIEW_THRESHOLD = 30;
export function needsLinkReview(e: LinkEvidence): boolean {
  return linkScore(e) >= LINK_REVIEW_THRESHOLD;
}

/** Normalise an email so plus-addressing and Gmail dots can't create "new" identities. */
export function normalizeEmail(email: string): string {
  const [local = "", domain = ""] = email.trim().toLowerCase().split("@");
  const base = local.split("+")[0] ?? "";
  const d = domain === "googlemail.com" ? "gmail.com" : domain;
  return `${d === "gmail.com" ? base.replace(/\./g, "") : base}@${d}`;
}
export function normalizePhone(phone: string): string {
  return phone.replace(/[^\d]/g, "").replace(/^00/, "");
}
