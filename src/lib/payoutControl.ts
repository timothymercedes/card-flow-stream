/**
 * Payout control: pure rules, no server imports.
 *
 * Sales are destination charges, so a seller's share sits in the seller's own provider balance. PullBid Live's
 * release rules (delivery + 4 hours, release percentages, holds) only reach real money when the provider pays that
 * balance out solely on PullBid Live's request. An account on an automatic schedule is paid by the provider itself.
 */
import { isProductionBackend } from "./paymentMode";

export const PAYOUT_CONTROL_SETTING = "SELLER_PAYOUT_CONTROL_RELEASED";
export const PAYOUT_CONTROL_REFUSAL = "This seller cannot take new sales right now. No charge was made.";

/** Real accounts change only with the Owner's setting; test accounts only on records that are not the app's. Unknown mode: off. */
export function payoutControlEnforced(input: { released: string | undefined; mode: "test" | "live" | null; backendUrl: string | undefined }): boolean {
  if (input.mode === "live") return input.released === "true";
  if (input.mode === "test") return !!input.backendUrl && !isProductionBackend(input.backendUrl);
  return false;
}

export type ControlAccount = {
  id: string;
  type?: string | null;
  country?: string | null;
  payouts_enabled?: boolean | null;
  metadata?: Record<string, string> | null;
  controller?: { stripe_dashboard?: { type?: string | null } | null } | null;
  settings?: { payouts?: { schedule?: { interval?: string | null; delay_days?: number | null } | null } | null } | null;
  external_accounts?: { data?: Array<{ id?: string | null; default_for_currency?: boolean | null; currency?: string | null }> | null } | null;
};
/** The payout destination's reference at the provider: undefined when the provider did not say (unknown), null when none is on file. */
export function payoutDestinationRef(account: ControlAccount): string | null | undefined {
  const all = account.external_accounts?.data;
  if (!Array.isArray(all)) return undefined;
  const d = all.find((e) => e?.default_for_currency === true && e?.currency === "usd");
  return typeof d?.id === "string" && d.id ? d.id : null;
}
export type ControlReason = "schedule_not_manual" | "owner_not_confirmed" | "seller_controls_payouts";
export type ControlAssessment = { status: "controlled" | "unsafe"; reasons: ControlReason[]; dashboard: string; interval: string | null; ownerMatches: boolean; platformCanSetSchedule: boolean };

/** What dashboard the seller has at the provider: "none", "express" or "full". Unknown counts as full (the cautious reading). */
export function dashboardOf(account: ControlAccount): string {
  const d = account.controller?.stripe_dashboard?.type;
  if (d === "none" || d === "express" || d === "full") return d;
  if (account.type === "custom") return "none";
  if (account.type === "express") return "express";
  return "full";
}

/** `linkedSellerId` is the seller PullBid Live has on record for this account, or null when it has none. */
export function assessPayoutControl(account: ControlAccount, linkedSellerId: string | null): ControlAssessment {
  const dashboard = dashboardOf(account);
  const interval = account.settings?.payouts?.schedule?.interval ?? null;
  const ownerMatches = !!linkedSellerId && account.metadata?.["seller_id"] === linkedSellerId;
  const reasons: ControlReason[] = [];
  if (interval !== "manual") reasons.push("schedule_not_manual");
  if (!ownerMatches) reasons.push("owner_not_confirmed");
  if (dashboard === "full") reasons.push("seller_controls_payouts");
  return { status: reasons.length ? "unsafe" : "controlled", reasons, dashboard, interval, ownerMatches, platformCanSetSchedule: dashboard !== "full" };
}

/** The provider's published limit on how long a balance may be held on payouts-on-request, by the account's country. */
export function holdingLimitDays(country: string | null | undefined): number {
  const c = (country ?? "").toUpperCase();
  if (c === "US") return 730;
  if (c === "TH") return 10;
  return 90;
}

/** The only change ever sent to an account: pay out on request. */
export const MANUAL_SCHEDULE = { settings: { payouts: { schedule: { interval: "manual" as const } } } };

export type RolloutSnapshot = { account: ControlAccount; linkedSellerId: string | null; availableCents: number; pendingCents: number; payoutsInFlight: number };
export type RolloutStep = { accountSuffix: string; country: string | null; current: string | null; target: "manual"; action: "set_manual" | "already_manual" | "cannot_enforce" | "confirm_owner_first"; fundsNote: string; holdingLimitDays: number };

/** The change plan for a set of accounts. It decides nothing about money: balances are only described. */
export function rolloutPlan(snapshots: RolloutSnapshot[]): RolloutStep[] {
  return snapshots.map((s) => {
    const a = assessPayoutControl(s.account, s.linkedSellerId);
    const action: RolloutStep["action"] = !a.platformCanSetSchedule ? "cannot_enforce" : !a.ownerMatches ? "confirm_owner_first" : a.interval === "manual" ? "already_manual" : "set_manual";
    const held = s.availableCents + s.pendingCents;
    const fundsNote = s.payoutsInFlight > 0 ? "Wait for the bank payout already on its way before changing."
      : held > 0 ? `Balance of ${(held / 100).toFixed(2)} at the provider: after the change it is paid only through withdrawals, under the release rules.`
      : held < 0 ? "Negative balance at the provider: no payout is possible until it is covered." : "No balance at the provider: nothing is affected.";
    return { accountSuffix: s.account.id.slice(-4), country: s.account.country ?? null, current: a.interval, target: "manual", action, fundsNote, holdingLimitDays: holdingLimitDays(s.account.country) };
  });
}

export const CONTROL_REASON_LABEL: Record<string, string> = {
  schedule_not_manual: "The provider pays this account automatically",
  owner_not_confirmed: "The account is not confirmed as this seller's",
  seller_controls_payouts: "The seller can start payouts from the provider's own dashboard",
};
