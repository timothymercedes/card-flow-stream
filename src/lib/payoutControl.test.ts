import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assessPayoutControl, holdingLimitDays, payoutControlEnforced, rolloutPlan, type ControlAccount } from "./payoutControl";
import { PRODUCTION_BACKEND_REF } from "./teamTestEnvironment";
import { monitorActions, monitorFlags, monitorState, notSentEvidence, type MonitorWithdrawalInput } from "./withdrawalMonitor";

const acct = (o: Partial<ControlAccount> & { interval?: string; dash?: string } = {}): ControlAccount => ({
  id: "acct_1TestAAAA", type: "express", country: "US", payouts_enabled: true, metadata: { seller_id: "s1" },
  controller: { stripe_dashboard: { type: o.dash ?? "express" } }, settings: { payouts: { schedule: { interval: o.interval ?? "manual" } } }, ...o,
});
const PROD = `https://${PRODUCTION_BACKEND_REF}.supabase.co`;
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("payout control", () => {
  it("an account is controlled only when it pays out on request, belongs to the seller and the seller has no full dashboard", () => {
    expect(assessPayoutControl(acct(), "s1").status).toBe("controlled");
    for (const interval of ["daily", "weekly", "monthly"]) expect(assessPayoutControl(acct({ interval }), "s1").reasons).toContain("schedule_not_manual");
    expect(assessPayoutControl(acct(), "someone-else").reasons).toContain("owner_not_confirmed");
    expect(assessPayoutControl(acct(), null).status).toBe("unsafe");
    const full = assessPayoutControl(acct({ dash: "full" }), "s1");
    expect(full.reasons).toContain("seller_controls_payouts");
    expect(full.platformCanSetSchedule).toBe(false);
    expect(assessPayoutControl({ id: "acct_1x", metadata: { seller_id: "s1" } }, "s1").status).toBe("unsafe");
  });
  it("is enforced on real accounts only with the Owner's setting, and in test mode only on isolated records", () => {
    expect(payoutControlEnforced({ mode: "live", released: undefined, backendUrl: PROD })).toBe(false);
    expect(payoutControlEnforced({ mode: "live", released: "TRUE", backendUrl: PROD })).toBe(false);
    expect(payoutControlEnforced({ mode: "live", released: "true", backendUrl: PROD })).toBe(true);
    expect(payoutControlEnforced({ mode: "test", released: "true", backendUrl: PROD })).toBe(false);
    expect(payoutControlEnforced({ mode: "test", released: undefined, backendUrl: "http://127.0.0.1:8001" })).toBe(true);
    expect(payoutControlEnforced({ mode: null, released: "true", backendUrl: undefined })).toBe(false);
  });
  it("uses the provider's holding limits by country", () => {
    expect(holdingLimitDays("US")).toBe(730); expect(holdingLimitDays("TH")).toBe(10); expect(holdingLimitDays("GB")).toBe(90); expect(holdingLimitDays(null)).toBe(90);
  });
  it("plans a change only where it can be enforced and never while a payout is on its way", () => {
    const plan = rolloutPlan([
      { account: acct({ interval: "daily" }), linkedSellerId: "s1", availableCents: 0, pendingCents: 0, payoutsInFlight: 0 },
      { account: acct({ interval: "daily", dash: "full" }), linkedSellerId: "s1", availableCents: 0, pendingCents: 0, payoutsInFlight: 0 },
      { account: acct({ interval: "daily" }), linkedSellerId: null, availableCents: 500, pendingCents: 0, payoutsInFlight: 1 },
      { account: acct(), linkedSellerId: "s1", availableCents: 1200, pendingCents: 300, payoutsInFlight: 0 },
    ]);
    expect(plan.map((p) => p.action)).toEqual(["set_manual", "cannot_enforce", "confirm_owner_first", "already_manual"]);
    expect(plan[2]?.fundsNote).toMatch(/Wait for the bank payout/);
    expect(plan[3]?.fundsNote).toContain("15.00");
  });
  it("only ever sends one change to the provider, and gates every sale path", () => {
    const server = read("./payoutControl.server.ts");
    expect(server.match(/accounts\.update\(/g)?.length).toBe(1);
    expect(server).toContain("accounts.update(accountId, MANUAL_SCHEDULE)");
    expect(server).not.toMatch(/payouts\.create|transfers\.create|accounts\.del/);
    for (const f of ["./auctionCharge.functions.ts", "./offers.functions.ts", "./createOffer.functions.ts", "./stripe-connect.functions.ts"]) expect(read(f), f).toContain("assertSellerPayoutControlled(");
    expect(read("./offers.functions.ts")).not.toContain("getStripeClientForCharge()");
  });
});

const w = (o: Partial<MonitorWithdrawalInput> = {}): MonitorWithdrawalInput => ({ id: "w1", sellerId: "s1", seller: "sam", amountCents: 950, status: "processing", requestedAt: "2026-05-22T05:56:00Z", updatedAt: "2026-05-22T05:56:00Z",
  failureReason: null, providerRef: null, reversedAt: null, sending: null, ...o });
const sending = (state: string, o = {}) => ({ state, providerPayoutId: "po_1", providerStatus: null, account: "acct_1", destinationLast4: "4819", environment: "test", amountCents: 950, attempts: 1, lastError: null, retryKey: "k", startedAt: "2026-12-12T00:00:00Z", submittedAt: null, paidAt: null, failedAt: null, returnedAt: null, ...o });
const NOW = Date.parse("2026-12-12T12:00:00Z");

describe("withdrawal monitoring", () => {
  it("never shows a withdrawal as paid without the bank confirmation", () => {
    expect(monitorState(w({ status: "completed", providerRef: "tr_x" }))).toBe("needs_review");
    expect(monitorFlags(w({ status: "completed", providerRef: "tr_x" }), NOW)).toContain("completed_without_bank_confirmation");
    expect(monitorState(w({ status: "completed", sending: sending("paid") }))).toBe("paid");
    expect(monitorState(w({ status: "processing", sending: sending("submitted") }))).toBe("on_its_way");
  });
  it("flags the stuck kind of record and offers only the safe correction", () => {
    const stuck = w();
    expect(monitorState(stuck)).toBe("no_sending_record");
    expect(monitorFlags(stuck, NOW)).toContain("in_progress_without_sending_record");
    expect(monitorActions(stuck, true)).toEqual(["record_not_sent"]);
    expect(monitorActions(stuck, false)).toEqual([]);
    expect(monitorActions(w({ sending: sending("submitted") }), true)).toEqual(["check_with_provider"]);
    expect(monitorActions(w({ providerRef: "po_9" }), true)).toEqual([]);
    expect(monitorActions(w({ status: "completed", sending: sending("paid") }), true)).toEqual(["check_with_provider"]);
  });
  it("flags amount, age and reference mismatches", () => {
    expect(monitorFlags(w({ sending: sending("submitted", { amountCents: 900, submittedAt: "2026-12-01T00:00:00Z" }) }), NOW)).toEqual(expect.arrayContaining(["amount_mismatch", "awaiting_bank_over_seven_days"]));
    expect(monitorFlags(w({ status: "completed", providerRef: "po_2", sending: sending("paid") }), NOW)).toContain("provider_reference_mismatch");
    expect(monitorFlags(w({ sending: sending("sending", { attempts: 5 }) }), NOW)).toEqual(expect.arrayContaining(["sending_over_one_hour", "repeated_attempts"]));
  });
  it("counts as evidence only a search that found no payout or transfer of that amount or naming the withdrawal", () => {
    const base = { withdrawalId: "w1", amountCents: 950, environment: "live", account: "acct_1", searchedFrom: "x", checkedAt: "y", balanceCents: 0 };
    expect(notSentEvidence({ ...base, payouts: [{ id: "po_a", amount: 180 }], transfers: [{ id: "tr_a", amount: 3556 }, { id: "tr_b", amount: 200 }] })).toMatchObject({ payouts_found: 0, transfers_found: 0, payouts_checked: 1, transfers_checked: 2 });
    expect(notSentEvidence({ ...base, payouts: [{ id: "po_a", amount: 950 }], transfers: [] }).payouts_found).toBe(1);
    expect(notSentEvidence({ ...base, payouts: [], transfers: [{ id: "tr_a", amount: 100, metadata: { payout_request_id: "w1" } }] }).transfers_found).toBe(1);
  });
  it("has no way to mark a withdrawal paid by hand", () => {
    const src = read("./withdrawalMonitor.functions.ts") + read("./withdrawalMonitor.server.ts") + read("../routes/admin_.owner.withdrawals.tsx");
    expect(src).not.toMatch(/complete_payout|withdrawal_apply_provider_state|payouts\.create|transfers\.create/);
    expect(read("./withdrawalMonitor.functions.ts").match(/isOwner\(context\.userId\)/g)?.length).toBe(4);
  });
});
