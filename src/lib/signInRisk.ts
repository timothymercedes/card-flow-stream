// Risk-based sign-in assessment (pure, client-safe). One signal alone is never an investigation: normal use on
// several devices, travel, a changing mobile network or a fresh browser session is recorded and closed. Staff are
// asked to look only when several independent signals appear together. Nothing here bans or restricts anyone.
import { responseFor, riskLevel, type RiskLevel } from "./accountRisk";
import type { SignInVerdict } from "./loginAlert";

export type SignInRiskFacts = {
  /** How the device itself was judged (see signInVerdict). */
  verdict: SignInVerdict;
  /** A country this account never signed in from. */
  newCountry: boolean;
  /** Faster than a flight between this sign-in and the last located one. */
  impossibleTravel: boolean;
  /** Another device of this account was active within the last hour, this far away (km); null when unknown. */
  concurrentDistanceKm: number | null;
  /** That other device was itself first seen within the last day. */
  concurrentAlsoUnfamiliar: boolean;
  /** Purchases this account paid for in the last two hours. */
  recentPurchases: number;
  /** Payment risk signals on the account in the last 14 days (failed or disputed payments). */
  paymentRiskSignals: number;
  /** Open fraud flags on the account. */
  openFraudFlags: number;
  /** Sensitive account changes in the last 48 hours (username, store name, payout or verification changes). */
  recentAccountChanges: number;
  /** Orders this account received as delivered: an established history lowers risk. */
  deliveredOrders: number;
};

export type SignInRiskReason = "unfamiliar_device" | "new_country" | "impossible_travel" | "concurrent_distant_sessions" | "purchases_during_risk"
  | "payment_risk" | "open_fraud_flags" | "account_changes";
export const RISK_REASON_LABEL: Record<SignInRiskReason, string> = {
  unfamiliar_device: "Device not seen before", new_country: "New country", impossible_travel: "Sign-ins too far apart to travel between",
  concurrent_distant_sessions: "Active on two distant devices at the same time", purchases_during_risk: "Purchases while the unusual sign-in was active",
  payment_risk: "Recent payment problems", open_fraud_flags: "Open fraud flag", account_changes: "Recent account changes",
};
/** Two devices count as "distant" from this many km apart: farther than one metropolitan area or a short drive. */
export const DISTANT_SESSION_KM = 300;

export type SignInRisk = {
  score: number; level: RiskLevel; reasons: SignInRiskReason[];
  /** Opens a staff investigation: at least two independent signals and a medium or higher score. */
  investigate: boolean;
  /** What staff are advised to consider; never applied automatically. */
  advice: "none" | "ask_member_to_verify" | "fraud_investigation";
};

export function assessSignInRisk(f: SignInRiskFacts): SignInRisk {
  const reasons: SignInRiskReason[] = [];
  let score = 0;
  const add = (reason: SignInRiskReason, points: number) => { reasons.push(reason); score += points; };
  const unfamiliar = f.verdict === "unfamiliar";
  const distant = f.concurrentDistanceKm != null && f.concurrentDistanceKm >= DISTANT_SESSION_KM;
  if (unfamiliar) add("unfamiliar_device", 10);
  if (f.newCountry) add("new_country", 25);
  if (f.impossibleTravel) add("impossible_travel", 35);
  if (distant) add("concurrent_distant_sessions", unfamiliar && f.concurrentAlsoUnfamiliar ? 35 : 25);
  // A purchase is a signal only next to an unusual sign-in; buying from a known device is ordinary.
  if (f.recentPurchases > 0 && (unfamiliar || distant || f.impossibleTravel)) add("purchases_during_risk", 15);
  if (f.paymentRiskSignals > 0) add("payment_risk", Math.min(20, 10 * f.paymentRiskSignals));
  if (f.openFraudFlags > 0) add("open_fraud_flags", 15);
  if (f.recentAccountChanges > 0 && (unfamiliar || f.newCountry)) add("account_changes", 10);
  if (f.deliveredOrders >= 5) score -= 10;
  score = Math.max(0, Math.min(100, score));
  const level = riskLevel(score);
  const investigate = reasons.length >= 2 && level !== "low";
  const response = responseFor(level);
  return { score, level: investigate ? level : "low", reasons, investigate,
    advice: !investigate ? "none" : response === "step_up_verification" ? "ask_member_to_verify" : "fraud_investigation" };
}

/** The record name for an investigation, by its strongest signal. */
export function investigationEvent(r: SignInRisk): string {
  if (r.reasons.includes("impossible_travel")) return "impossible_travel";
  if (r.reasons.includes("concurrent_distant_sessions")) return "concurrent_sessions";
  if (r.reasons.includes("new_country") && r.reasons.includes("unfamiliar_device")) return "new_device_new_country";
  return "sign_in_risk";
}
