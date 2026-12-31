// Withdrawal fee policy and the Seller Payout & Connect Fee Reserve (built switched off, Dec 31 2026).
// Expected values come from the Owner's rule: 1% standard, 2% instant, on the gross amount requested, whole cents.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FEE_POLICY_VERSION_SETTING, INSTANT_AVAILABLE_SETTING, INSTANT_FEE_SETTING, QUOTE_LIFETIME_MS, STANDARD_FEE_SETTING, WITHDRAWAL_FEE_POLICIES, feeAfterPayout, feeDisclosure, feeForGross, proposedSamples, quoteStillValid, quoteWithdrawal, withdrawalFeeState, type FeePolicy } from "@/lib/withdrawalFee";
import { KIND_SIGN, lineProblem, proposalImpact, proposedHistoricalEntries, reserveCsv, reservePosition, type ReserveLine } from "@/lib/payoutFeeReserve";

const NOW = Date.parse("2027-03-01T00:00:00Z");
const approved: FeePolicy = { version: "wf-test", standardBps: 100, instantBps: 200, basis: "gross_requested", approved: true, agreementVersion: "sa-test", collectionMethod: "verified", effectiveAt: "2027-02-01T00:00:00Z" };
const allOn = { [FEE_POLICY_VERSION_SETTING]: "wf-test", [STANDARD_FEE_SETTING]: "true", [INSTANT_AVAILABLE_SETTING]: "true", [INSTANT_FEE_SETTING]: "true" };
const on = withdrawalFeeState(allOn, NOW, [approved]);
const quote = (grossCents: number, method: "standard" | "instant" = "standard", state = on) => { const r = quoteWithdrawal({ grossCents, method, state }); if (!r.ok) throw new Error(r.reason); return r.quote; };

describe("withdrawal fees are off", () => {
  it("has no fee, no instant method and today's free standard withdrawal with no settings", () => {
    const s = withdrawalFeeState({}, NOW);
    expect([s.standardFeeOn, s.instantAvailable, s.instantFeeOn, s.policy]).toEqual([false, false, false, null]);
    expect(quote(374, "standard", s)).toMatchObject({ feeCents: 0, netCents: 374, policyVersion: "none" });
    expect(quoteWithdrawal({ grossCents: 374, method: "instant", state: s })).toEqual({ ok: false, reason: "instant_unavailable" });
    expect(feeDisclosure(quote(374, "standard", s))).toBeNull();
  });
  it("stays off when every switch says true but the only policy is an unapproved draft", () => {
    expect(WITHDRAWAL_FEE_POLICIES.every((p) => !p.approved && !p.agreementVersion && !p.collectionMethod && !p.effectiveAt)).toBe(true);
    const s = withdrawalFeeState({ ...allOn, [FEE_POLICY_VERSION_SETTING]: WITHDRAWAL_FEE_POLICIES[0]!.version }, NOW);
    expect([s.standardFeeOn, s.instantAvailable, s.instantFeeOn]).toEqual([false, false, false]);
    expect(s.offBecause.length).toBeGreaterThan(0);
  });
  it.each([
    ["no agreement version", { agreementVersion: null }], ["no confirmed collection method", { collectionMethod: null }], ["not approved", { approved: false }],
    ["effective date not reached", { effectiveAt: "2027-04-01T00:00:00Z" }], ["no effective date", { effectiveAt: null }], ["invalid rate", { standardBps: 10000 }],
  ])("stays off with %s", (_name, change) => {
    const s = withdrawalFeeState(allOn, NOW, [{ ...approved, ...change }]);
    expect([s.standardFeeOn, s.instantAvailable, s.instantFeeOn]).toEqual([false, false, false]);
  });
  it("needs exactly \"true\"; an instant fee can never be on without the instant method", () => {
    expect(withdrawalFeeState({ ...allOn, [STANDARD_FEE_SETTING]: "TRUE" }, NOW, [approved]).standardFeeOn).toBe(false);
    expect(withdrawalFeeState({ ...allOn, [STANDARD_FEE_SETTING]: "1" }, NOW, [approved]).standardFeeOn).toBe(false);
    expect(withdrawalFeeState({ ...allOn, [INSTANT_AVAILABLE_SETTING]: "false" }, NOW, [approved]).instantFeeOn).toBe(false);
    expect(withdrawalFeeState({ ...allOn, [FEE_POLICY_VERSION_SETTING]: "other" }, NOW, [approved]).standardFeeOn).toBe(false);
  });
  it("the withdrawal request refuses, before anything else, if a fee were on without its collection step", () => {
    const src = readFileSync("src/lib/payouts.functions.ts", "utf8");
    const guard = src.indexOf("FEE_NOT_READY_MESSAGE"), request = src.indexOf('rpc("seller_request_withdrawal"');
    expect(guard).toBeGreaterThan(0);
    expect(guard).toBeLessThan(request);
  });
});

describe("the fee calculation", () => {
  it("standard 1% of the amount requested", () => {
    expect([374, 1000, 10000, 100000].map((g) => { const q = quote(g); return [q.feeCents, q.netCents]; })).toEqual([[4, 370], [10, 990], [100, 9900], [1000, 99000]]);
  });
  it("instant 2% of the amount requested", () => {
    expect([374, 1000, 10000, 100000].map((g) => { const q = quote(g, "instant"); return [q.feeCents, q.netCents]; })).toEqual([[7, 367], [20, 980], [200, 9800], [2000, 98000]]);
  });
  it("rounds half a cent up and has no minimum", () => {
    expect([1, 49, 50, 149, 150].map((g) => feeForGross(g, 100))).toEqual([0, 0, 1, 1, 2]);
    expect(quote(1)).toMatchObject({ feeCents: 0, netCents: 1 });
  });
  it("fee plus deposit always equals the amount requested and the deposit is never zero or negative", () => {
    for (let g = 1; g <= 5000; g++) for (const m of ["standard", "instant"] as const) { const q = quote(g, m); expect(q.feeCents + q.netCents).toBe(g); expect(q.netCents).toBeGreaterThan(0); expect(q.feeCents).toBeGreaterThanOrEqual(0); }
  });
  it("refuses amounts that are not whole cents above zero", () => {
    for (const g of [0, -1, 1.5, NaN, Infinity]) expect(quoteWithdrawal({ grossCents: g, method: "standard", state: on })).toEqual({ ok: false, reason: "invalid_amount" });
  });
  it("matches the database package's calculation", () => {
    const sql = readFileSync("release-candidates/withdrawal-fee-reserve/schema.sql", "utf8");
    expect(sql).toContain("select ((_gross_cents::bigint * _bps + 5000) / 10000)::integer");
    expect(sql).toContain("values ('wf-draft-1', 100, 200,");
  });
  it("discloses the fee and the deposit only when a fee applies", () => {
    expect(feeDisclosure(quote(374))).toEqual({ amount: "$3.74", fee: "$0.04", net: "$3.70", method: "standard" });
  });
});

describe("a stale quote is refused", () => {
  const q = quote(10000), seen = { method: "standard" as const, grossCents: 10000, feeCents: 100, netCents: 9900, policyVersion: "wf-test", last4: "4819", quotedAt: NOW };
  it("accepts the same figures within ten minutes", () => { expect(quoteStillValid(seen, q, "4819", NOW + QUOTE_LIFETIME_MS)).toEqual({ ok: true }); });
  it("refuses after ten minutes, a future time, a changed policy, amount or destination", () => {
    expect(quoteStillValid(seen, q, "4819", NOW + QUOTE_LIFETIME_MS + 1)).toEqual({ ok: false, reason: "expired" });
    expect(quoteStillValid({ ...seen, quotedAt: NOW + 5 }, q, "4819", NOW)).toEqual({ ok: false, reason: "expired" });
    expect(quoteStillValid({ ...seen, policyVersion: "none" }, q, "4819", NOW)).toEqual({ ok: false, reason: "policy_changed" });
    expect(quoteStillValid({ ...seen, feeCents: 0, netCents: 10000 }, q, "4819", NOW)).toEqual({ ok: false, reason: "amount_changed" });
    expect(quoteStillValid(seen, q, "3978", NOW)).toEqual({ ok: false, reason: "destination_changed" });
  });
});

describe("what happens to a fee as the payout moves", () => {
  const base = { feeCents: 100, grossCents: 10000, alreadyCollectedCents: 0, alreadyRefundedCents: 0 };
  it("is taken only when the payout is paid, and only once", () => {
    expect(feeAfterPayout({ ...base, event: "paid" })).toEqual({ collectCents: 100, refundCents: 0 });
    expect(feeAfterPayout({ ...base, alreadyCollectedCents: 100, event: "paid" })).toEqual({ collectCents: 0, refundCents: 0 });
  });
  it("is never taken for a failed, cancelled or unsent payout", () => {
    for (const event of ["failed", "canceled", "not_sent"] as const) expect(feeAfterPayout({ ...base, event })).toEqual({ collectCents: 0, refundCents: 0 });
  });
  it("goes back once when the payout is returned, and in proportion for a partial reversal", () => {
    expect(feeAfterPayout({ ...base, alreadyCollectedCents: 100, event: "returned" })).toEqual({ collectCents: 0, refundCents: 100 });
    expect(feeAfterPayout({ ...base, alreadyCollectedCents: 100, alreadyRefundedCents: 100, event: "returned" })).toEqual({ collectCents: 0, refundCents: 0 });
    expect(feeAfterPayout({ ...base, alreadyCollectedCents: 100, event: "partially_reversed", reversedGrossCents: 2500 })).toEqual({ collectCents: 0, refundCents: 25 });
    expect(feeAfterPayout({ ...base, alreadyCollectedCents: 100, alreadyRefundedCents: 25, event: "partially_reversed", reversedGrossCents: 2500 })).toEqual({ collectCents: 0, refundCents: 0 });
    expect(feeAfterPayout({ ...base, alreadyCollectedCents: 100, alreadyRefundedCents: 25, event: "partially_reversed", reversedGrossCents: 999999 })).toEqual({ collectCents: 0, refundCents: 75 });
  });
});

describe("the reserve record", () => {
  const line = (kind: ReserveLine["kind"], amountCents: number, extra: Partial<ReserveLine> = {}): ReserveLine => ({ id: 1, environment: "live", kind, amountCents, period: null, sellerId: null, payoutRequestId: null, providerRef: null, note: null, createdAt: "2027-03-01T00:00:00Z", ...extra });
  const lines = [line("fee_collected", 220), line("fee_refunded", -120), line("provider_account_month", -400), line("provider_standard_payout", -76), line("provider_cost_refund", 26), line("adjustment", 300), line("liability_accrued", 650), line("liability_settled", -450)];
  it("adds up without counting anything twice", () => {
    const p = reservePosition(lines, null);
    expect(p).toMatchObject({ feesCollectedCents: 220, feesRefundedCents: 120, netFeesCents: 100, accountMonthCents: 400, standardPayoutCents: 76, costRefundsCents: 26, providerCostsCents: 450, adjustmentsCents: 300, balanceCents: -50, commitmentsCents: 200, shortfallCents: 250, surplusCents: null });
    expect(p.feesCollectedCents - p.feesRefundedCents - p.providerCostsCents + p.adjustmentsCents - p.classifiedCents).toBe(p.balanceCents);
  });
  it("shows a surplus only above commitments and an approved target", () => {
    const rich = [line("fee_collected", 10000), line("provider_standard_payout", -2000), line("liability_accrued", 1000)];
    expect(reservePosition(rich, null).surplusCents).toBeNull();
    expect(reservePosition(rich, 5000)).toMatchObject({ balanceCents: 8000, commitmentsCents: 1000, shortfallCents: 0, surplusCents: 2000 });
    expect(reservePosition(rich, 9000).surplusCents).toBe(0);
  });
  it("an empty record is empty, not a balance", () => { expect(reservePosition([], null)).toMatchObject({ balanceCents: 0, lines: 0, surplusCents: null }); });
  it("refuses a line entered the wrong way round", () => {
    expect(lineProblem({ kind: "fee_collected", amountCents: -1 })).not.toBeNull();
    expect(lineProblem({ kind: "provider_account_month", amountCents: 200 })).not.toBeNull();
    expect(lineProblem({ kind: "adjustment", amountCents: 0 })).not.toBeNull();
    expect(lineProblem({ kind: "adjustment", amountCents: -5 })).toBeNull();
    expect(Object.keys(KIND_SIGN).length).toBe(10);
  });
  it("proposes only Stripe's Connect payout and account charges, by Stripe's id, never one already recorded", () => {
    const records = [
      { id: "txn_tax", createdAt: "2026-12-29T12:36:08Z", amountCents: -10, currency: "usd", description: "Tax Api Calculation (2026-12-28)" },
      { id: "txn_acct", createdAt: "2026-06-01T05:47:04Z", amountCents: -200, currency: "usd", description: "Connect (2026-05-01 - 2026-05-31): Active Account Billing" },
      { id: "txn_pay", createdAt: "2026-06-01T05:26:38Z", amountCents: -25, currency: "usd", description: "Connect (2026-05-01 - 2026-05-31): Payout Fee" },
      { id: "txn_other", createdAt: "2026-06-02T00:00:00Z", amountCents: -5, currency: "usd", description: "Connect (2026-05-01 - 2026-05-31): Something new" },
      { id: "txn_null", createdAt: "2026-06-02T00:00:00Z", amountCents: -5, currency: "usd", description: null },
    ];
    const first = proposedHistoricalEntries(records, new Set());
    expect(first.proposed.map((p) => [p.providerRef, p.kind, p.amountCents, p.period])).toEqual([["txn_pay", "provider_standard_payout", -25, "2026-05"], ["txn_acct", "provider_account_month", -200, "2026-05"]]);
    expect(first.leftOut).toBe(3);
    expect(proposalImpact(reservePosition([], null), first.proposed)).toEqual({ beforeBalanceCents: 0, changeCents: -225, afterBalanceCents: -225, afterShortfallCents: 225 });
    expect(proposedHistoricalEntries(records, new Set(["txn_pay", "txn_acct"])).proposed).toEqual([]);
  });
  it("exports every line and neutralises spreadsheet formulas", () => {
    const csv = reserveCsv([line("adjustment", -5, { note: "=cmd()", providerRef: "a,b" })]);
    expect(csv.split("\n")[0]).toBe("id,created_at,environment,kind,amount_cents,period,seller_id,payout_request_id,provider_reference,note");
    expect(csv).toContain(`"a,b"`); expect(csv).toContain(`"'=cmd()"`); expect(csv).toContain(",-5,");
  });
});

describe("nothing here can take money out or switch itself on", () => {
  it("the server files only read", () => {
    for (const f of ["src/lib/withdrawalFee.server.ts", "src/lib/withdrawalFee.functions.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src).not.toMatch(/\.(insert|update|upsert|delete|rpc)\(/);
      expect(src).not.toMatch(/payouts\.create|transfers\.create|refunds\.create|\.create\(/);
    }
  });
  it("the database package is not in the migration folder and leaves the surplus switch impossible to turn on", () => {
    const sql = readFileSync("release-candidates/withdrawal-fee-reserve/schema.sql", "utf8");
    expect(sql).toContain("check (surplus_transfer_on = false)");
    expect(sql).not.toMatch(/create or replace function|alter table public\.(?!withdrawal_fee|payout_fee_reserve)|drop /i);
    expect(sql.match(/default false/g)!.length).toBeGreaterThanOrEqual(4);
  });
  it("samples for the report", () => {
    expect(proposedSamples([374, 1000, 10000, 100000]).map((s) => `${s.method}:${s.grossCents}:${s.feeCents}:${s.netCents}:${s.providerEstimateCents}`)).toEqual([
      "standard:374:100:274:26", "instant:374:7:367:50", "standard:1000:100:900:27", "instant:1000:20:980:50",
      "standard:10000:100:9900:50", "instant:10000:200:9800:98", "standard:100000:1000:99000:273", "instant:100000:2000:98000:980",
    ]);
  });
});
