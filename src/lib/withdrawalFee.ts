// Withdrawal fee policy (Owner approved BUILD ONLY, Dec 31 2026). Pure rules: no database, no provider, no clock.
// Nothing here charges anyone. A fee applies only when its switch is exactly "true" AND the policy version named by the
// settings is marked approved in this file; the only version here is a draft, so every fee is off whatever a setting says.
// Fee basis: the GROSS amount the seller asks to withdraw. Net deposited = gross - fee. Whole cents only.

export type WithdrawalMethod = "standard" | "instant";
export type FeePolicy = {
  version: string;
  standardBps: number;
  /** Owner's revised schedule (Dec 31 2026): standard withdrawals STRICTLY BELOW `standardSmallBelowCents` pay `standardSmallBps` instead. Both set or both absent. */
  standardSmallBps?: number | null;
  standardSmallBelowCents?: number | null;
  instantBps: number;
  basis: "gross_requested";
  /** Set only when the Owner has approved Stripe's written cost answers, the collection method and the Seller Agreement amendment. */
  approved: boolean;
  /** The Seller Agreement version that discloses this policy; null until one is approved. */
  agreementVersion: string | null;
  /** How the fee is actually taken from the seller, once Stripe confirms a supported way. Null = not verified, cannot activate. */
  collectionMethod: string | null;
  /** Fees apply to withdrawals requested at or after this instant only (never to earlier or pending requests). */
  effectiveAt: string | null;
};

export const WITHDRAWAL_FEE_POLICIES: readonly FeePolicy[] = [
  // Current proposal: standard 2% under $100.00 requested, 1% from $100.00; instant 2% at any eligible amount. No minimum, no fixed fee.
  { version: "wf-draft-2", standardBps: 100, standardSmallBps: 200, standardSmallBelowCents: 10000, instantBps: 200, basis: "gross_requested", approved: false, agreementVersion: null, collectionMethod: null, effectiveAt: null },
  // Superseded proposal (flat 1% standard); kept because the installed database record names it.
  { version: "wf-draft-1", standardBps: 100, instantBps: 200, basis: "gross_requested", approved: false, agreementVersion: null, collectionMethod: null, effectiveAt: null },
];

export const STANDARD_FEE_SETTING = "WITHDRAWAL_FEE_STANDARD_RELEASED";
export const INSTANT_AVAILABLE_SETTING = "INSTANT_WITHDRAWAL_RELEASED";
export const INSTANT_FEE_SETTING = "WITHDRAWAL_FEE_INSTANT_RELEASED";
export const FEE_POLICY_VERSION_SETTING = "WITHDRAWAL_FEE_POLICY_VERSION";

export type FeeState = {
  policy: FeePolicy | null;
  standardFeeOn: boolean;
  instantAvailable: boolean;
  instantFeeOn: boolean;
  /** Why everything is off, in the Owner's words; empty when a fee is on. */
  offBecause: string[];
};

const on = (v: string | undefined) => v === "true";

/** Reads the switches. Anything missing, misspelled, unapproved or not yet effective leaves that part off. */
export function withdrawalFeeState(env: Record<string, string | undefined>, now: number, policies: readonly FeePolicy[] = WITHDRAWAL_FEE_POLICIES): FeeState {
  const named = env[FEE_POLICY_VERSION_SETTING];
  const found = policies.find((p) => p.version === named) ?? null;
  const offBecause: string[] = [];
  if (!named) offBecause.push("No fee policy version is selected.");
  else if (!found) offBecause.push("The selected fee policy version does not exist.");
  else {
    if (!found.approved) offBecause.push("The fee policy is a draft the Owner has not approved.");
    if (!found.agreementVersion) offBecause.push("No approved Seller Agreement version discloses the fee.");
    if (!found.collectionMethod) offBecause.push("Stripe has not confirmed a supported way to collect the fee.");
    if (!found.effectiveAt || !(Date.parse(found.effectiveAt) <= now)) offBecause.push("The fee policy has no effective date that has arrived.");
    if (!validPolicy(found)) offBecause.push("The fee policy has an invalid rate.");
  }
  const usable = offBecause.length === 0 ? found : null;
  const standardFeeOn = !!usable && on(env[STANDARD_FEE_SETTING]);
  // Instant withdrawals are a separate switch; an instant fee can never be on while the method itself is off.
  const instantAvailable = on(env[INSTANT_AVAILABLE_SETTING]) && !!usable;
  const instantFeeOn = instantAvailable && on(env[INSTANT_FEE_SETTING]);
  if (usable && !standardFeeOn && !instantFeeOn) offBecause.push("Both fee switches are off.");
  return { policy: usable, standardFeeOn, instantAvailable, instantFeeOn, offBecause };
}

export function validPolicy(p: FeePolicy): boolean {
  const small = p.standardSmallBps ?? null, below = p.standardSmallBelowCents ?? null;
  if ((small === null) !== (below === null)) return false;
  if (below !== null && !(Number.isSafeInteger(below) && below > 0)) return false;
  return [p.standardBps, p.instantBps, ...(small === null ? [] : [small])].every((b) => Number.isInteger(b) && b >= 0 && b < 10000) && p.basis === "gross_requested";
}
/** The rate for one withdrawal. The threshold compares whole cents: 9999 is below $100.00, 10000 is not. */
export function policyBps(p: FeePolicy, method: WithdrawalMethod, grossCents: number): number {
  if (method === "instant") return p.instantBps;
  const below = p.standardSmallBelowCents ?? null, small = p.standardSmallBps ?? null;
  return below !== null && small !== null && grossCents < below ? small : p.standardBps;
}
export type FeeTier = "standard_small" | "standard" | "instant";
export function feeTier(p: FeePolicy | null, method: WithdrawalMethod, grossCents: number): FeeTier {
  return method === "instant" ? "instant" : p && (p.standardSmallBelowCents ?? null) !== null && grossCents < p.standardSmallBelowCents! ? "standard_small" : "standard";
}

/** Deterministic: half a cent rounds up, computed in whole numbers only (never floating point money). */
export function feeForGross(grossCents: number, bps: number): number {
  if (!Number.isSafeInteger(grossCents) || grossCents <= 0) throw new Error("The amount must be a whole number of cents above zero.");
  if (!Number.isInteger(bps) || bps < 0 || bps >= 10000) throw new Error("The fee rate is invalid.");
  return Math.floor((grossCents * bps + 5000) / 10000);
}

export type WithdrawalQuote = {
  method: WithdrawalMethod;
  grossCents: number;
  feeCents: number;
  netCents: number;
  bps: number;
  /** "none" when no fee policy applies: the request is today's free standard withdrawal. */
  policyVersion: string;
  basis: "gross_requested";
};
export type QuoteResult = { ok: true; quote: WithdrawalQuote } | { ok: false; reason: "instant_unavailable" | "invalid_amount" | "nothing_left" };

/** The one calculation, used by the server for the quote and again when the seller confirms. */
export function quoteWithdrawal(input: { grossCents: number; method: WithdrawalMethod; state: FeeState }): QuoteResult {
  const { grossCents, method, state } = input;
  if (!Number.isSafeInteger(grossCents) || grossCents <= 0) return { ok: false, reason: "invalid_amount" };
  if (method === "instant" && !state.instantAvailable) return { ok: false, reason: "instant_unavailable" };
  const feeOn = method === "standard" ? state.standardFeeOn : state.instantFeeOn;
  const bps = feeOn && state.policy ? policyBps(state.policy, method, grossCents) : 0;
  const feeCents = bps ? feeForGross(grossCents, bps) : 0;
  const netCents = grossCents - feeCents;
  if (netCents <= 0) return { ok: false, reason: "nothing_left" };
  return { ok: true, quote: { method, grossCents, feeCents, netCents, bps, policyVersion: feeOn && state.policy ? state.policy.version : "none", basis: "gross_requested" } };
}

export const QUOTE_LIFETIME_MS = 10 * 60 * 1000;
/** What the seller saw. The server recomputes and compares; any difference means the quote is stale. */
export type QuoteSeen = { method: WithdrawalMethod; grossCents: number; feeCents: number; netCents: number; policyVersion: string; last4: string | null; quotedAt: number };
export type QuoteCheck = { ok: true } | { ok: false; reason: "expired" | "policy_changed" | "amount_changed" | "destination_changed" };

export function quoteStillValid(seen: QuoteSeen, current: WithdrawalQuote, currentLast4: string | null, now: number): QuoteCheck {
  if (!(now - seen.quotedAt >= 0) || now - seen.quotedAt > QUOTE_LIFETIME_MS) return { ok: false, reason: "expired" };
  if (seen.policyVersion !== current.policyVersion || seen.method !== current.method) return { ok: false, reason: "policy_changed" };
  if (seen.grossCents !== current.grossCents || seen.feeCents !== current.feeCents || seen.netCents !== current.netCents) return { ok: false, reason: "amount_changed" };
  if ((seen.last4 ?? null) !== (currentLast4 ?? null)) return { ok: false, reason: "destination_changed" };
  return { ok: true };
}
export const STALE_QUOTE_MESSAGE = "The withdrawal details changed after you saw them. Nothing was requested. Review the new amount and confirm again.";
export const FEE_NOT_READY_MESSAGE = "Withdrawal fees are not ready to be collected, so this request was refused. Nothing was requested and no fee was taken.";

/** What happens to a fee as the payout moves. A fee exists only for a payout the provider confirmed as paid. */
export type FeeOutcome = { collectCents: number; refundCents: number };
export function feeAfterPayout(input: { feeCents: number; grossCents: number; alreadyCollectedCents: number; alreadyRefundedCents: number; event: "paid" | "failed" | "canceled" | "not_sent" | "returned" | "partially_reversed"; reversedGrossCents?: number }): FeeOutcome {
  const { feeCents, grossCents, alreadyCollectedCents, alreadyRefundedCents, event } = input;
  if (event === "paid") return { collectCents: Math.max(0, feeCents - alreadyCollectedCents), refundCents: 0 };
  const outstanding = Math.max(0, alreadyCollectedCents - alreadyRefundedCents);
  if (event === "partially_reversed") {
    const back = Math.min(Math.max(0, input.reversedGrossCents ?? 0), grossCents);
    // The same share of the fee as the share of the withdrawal that came back, never more than what is still held.
    const owed = grossCents > 0 ? Math.floor((feeCents * back) / grossCents) : 0;
    return { collectCents: 0, refundCents: Math.min(outstanding, Math.max(0, owed - alreadyRefundedCents)) };
  }
  // failed, canceled, not sent, returned: the seller pays nothing; whatever was collected goes back exactly once.
  return { collectCents: 0, refundCents: outstanding };
}

// Stripe's PUBLISHED list prices for a platform that handles pricing (United States). NOT the contract: Stripe has not
// confirmed in writing whether these are PullBid Live's rates, whether they stack, or whether they bill on gross or net.
export const LIST_PRICE_UNVERIFIED = { standardBps: 25, standardFixedCents: 25, instantBps: 100, instantMinimumCents: 50, activeAccountMonthCents: 200 } as const;
export function listPriceProviderCost(method: WithdrawalMethod, payoutCents: number): number {
  const p = LIST_PRICE_UNVERIFIED;
  if (method === "standard") return Math.floor((payoutCents * p.standardBps + 5000) / 10000) + p.standardFixedCents;
  return Math.max(p.instantMinimumCents, Math.floor((payoutCents * p.instantBps + 5000) / 10000));
}

/** Stripe's published Account Debits price (1.5% of the amount debited). Unverified for this account, like the rest. */
export const LIST_PRICE_ACCOUNT_DEBIT_BPS_UNVERIFIED = 150;
export type CostGapRow = { method: WithdrawalMethod; grossCents: number; feeCents: number; netCents: number; payoutCostCents: number; debitCostCents: number; providerEstimateCents: number; gapCents: number; covered: boolean };
/**
 * Where the proposed fee would not cover Stripe's published per-payout price. An estimate from list prices only: the
 * monthly active-account charge is NOT included (it is per seller per month, not per payout), and a standard fee taken
 * by account debit adds the published debit price on the fee itself. Reports the gap; sets no minimum and no extra fee.
 */
export function payoutCostGap(grossCents: number, method: WithdrawalMethod, policy: FeePolicy = WITHDRAWAL_FEE_POLICIES[0]!): CostGapRow {
  const feeCents = feeForGross(grossCents, policyBps(policy, method, grossCents)), netCents = grossCents - feeCents;
  const payoutCostCents = listPriceProviderCost(method, netCents);
  const debitCostCents = method === "standard" && feeCents > 0 ? Math.floor((feeCents * LIST_PRICE_ACCOUNT_DEBIT_BPS_UNVERIFIED + 5000) / 10000) : 0;
  const providerEstimateCents = payoutCostCents + debitCostCents, gapCents = Math.max(0, providerEstimateCents - feeCents);
  return { method, grossCents, feeCents, netCents, payoutCostCents, debitCostCents, providerEstimateCents, gapCents, covered: gapCents === 0 };
}
/** The smallest withdrawal (whole cents) from which this and every larger amount up to the limit is covered by the fee, or null. */
export function costCoveredFrom(method: WithdrawalMethod, policy: FeePolicy = WITHDRAWAL_FEE_POLICIES[0]!, limitCents = 100_000): number | null {
  let from: number | null = null;
  for (let g = limitCents; g >= 2; g--) { if (payoutCostGap(g, method, policy).covered) from = g; else break; }
  return from;
}

/** Sample rows for the proposed rates (as if switched on). The provider cost is an estimate from list prices on the amount actually sent. */
export function proposedSamples(grossList: readonly number[], policy: FeePolicy = WITHDRAWAL_FEE_POLICIES[0]!) {
  return grossList.flatMap((grossCents) => (["standard", "instant"] as const).map((method) => {
    const feeCents = feeForGross(grossCents, policyBps(policy, method, grossCents));
    const netCents = grossCents - feeCents, providerEstimateCents = listPriceProviderCost(method, netCents);
    return { method, grossCents, feeCents, netCents, providerEstimateCents, reserveEffectCents: feeCents - providerEstimateCents };
  }));
}

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
const pct = (bps: number) => `${(bps / 100).toFixed(bps % 100 ? 2 : 0)}%`;
/** The schedule in plain words, for the quote, the agreement and the Owner's screens. */
export function feeScheduleText(p: FeePolicy): string {
  const below = p.standardSmallBelowCents ?? null, small = p.standardSmallBps ?? null;
  const standard = below !== null && small !== null ? `Standard withdrawals under ${usd(below)}: ${pct(small)}. Standard withdrawals of ${usd(below)} or more: ${pct(p.standardBps)}.` : `Standard withdrawals: ${pct(p.standardBps)}.`;
  return `${standard} Instant withdrawals: ${pct(p.instantBps)}. The fee is calculated on the amount you ask to withdraw. There is no minimum fee and no fixed fee.`;
}
/** The confirmation wording. With no fee and the standard method it returns null, and today's wording is used unchanged. */
export function feeDisclosure(quote: WithdrawalQuote, policy: FeePolicy | null = null): { amount: string; fee: string; net: string; method: WithdrawalMethod; rate?: string; schedule?: string; note?: string } | null {
  if (quote.feeCents === 0 && quote.method === "standard") return null;
  const base = { amount: usd(quote.grossCents), fee: usd(quote.feeCents), net: usd(quote.netCents), method: quote.method };
  if (!policy || policy.version !== quote.policyVersion) return base;
  const below = policy.standardSmallBelowCents ?? null;
  // Shown before the seller confirms, so nobody pays the higher rate just under the threshold without knowing.
  const note = quote.method === "standard" && below !== null && quote.grossCents < below ? `Withdrawals of ${usd(below)} or more are charged ${pct(policy.standardBps)} instead of ${pct(quote.bps)}. For example, ${usd(below)} would cost ${usd(feeForGross(below, policy.standardBps))}.` : undefined;
  return { ...base, rate: pct(quote.bps), schedule: feeScheduleText(policy), ...(note ? { note } : {}) };
}
