// Owner's revised proposal (Dec 31 2026): standard 2% strictly below $100.00 requested, 1% from $100.00; instant 2%.
// Proposal only: the version is an unapproved draft, so nothing here can charge.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { FEE_POLICY_VERSION_SETTING, INSTANT_AVAILABLE_SETTING, INSTANT_FEE_SETTING, STANDARD_FEE_SETTING, WITHDRAWAL_FEE_POLICIES, feeAfterPayout, feeDisclosure, feeScheduleText, feeTier, policyBps, quoteWithdrawal, validPolicy, withdrawalFeeState, type FeePolicy } from "@/lib/withdrawalFee";
import { feeAccountingRow, type FeeCharge } from "@/lib/withdrawalFeeWorkflow";

const draft = WITHDRAWAL_FEE_POLICIES[0]!;
const live: FeePolicy = { ...draft, version: "wf-test-2", approved: true, agreementVersion: "sa-test", collectionMethod: "test", effectiveAt: "2027-01-01T00:00:00Z" };
const state = withdrawalFeeState({ [FEE_POLICY_VERSION_SETTING]: "wf-test-2", [STANDARD_FEE_SETTING]: "true", [INSTANT_AVAILABLE_SETTING]: "true", [INSTANT_FEE_SETTING]: "true" }, Date.parse("2027-02-01T00:00:00Z"), [live]);
const q = (grossCents: number, method: "standard" | "instant" = "standard") => { const r = quoteWithdrawal({ grossCents, method, state }); if (!r.ok) throw new Error(r.reason); return r.quote; };

describe("revised withdrawal fee schedule (proposal)", () => {
  it("the current proposal is a draft that cannot be switched on, with a whole-cent threshold of 10000", () => {
    expect(draft).toMatchObject({ version: "wf-draft-2", standardBps: 100, standardSmallBps: 200, standardSmallBelowCents: 10000, instantBps: 200, approved: false });
    const s = withdrawalFeeState({ [FEE_POLICY_VERSION_SETTING]: "wf-draft-2", [STANDARD_FEE_SETTING]: "true", [INSTANT_AVAILABLE_SETTING]: "true", [INSTANT_FEE_SETTING]: "true" }, Date.now());
    expect([s.standardFeeOn, s.instantAvailable, s.instantFeeOn]).toEqual([false, false, false]);
    expect(quoteWithdrawal({ grossCents: 9999, method: "standard", state: s })).toMatchObject({ ok: true, quote: { feeCents: 0, netCents: 9999, policyVersion: "none" } });
  });
  it("$99.99 pays 2% and $100.00 pays 1%: the exact boundary", () => {
    expect(q(9999)).toMatchObject({ bps: 200, feeCents: 200, netCents: 9799 });
    expect(q(10000)).toMatchObject({ bps: 100, feeCents: 100, netCents: 9900 });
    expect(q(10001)).toMatchObject({ bps: 100, feeCents: 100, netCents: 9901 });
    expect([policyBps(live, "standard", 9999), policyBps(live, "standard", 10000)]).toEqual([200, 100]);
  });
  it("instant is 2% at any amount", () => {
    expect(q(9999, "instant")).toMatchObject({ bps: 200, feeCents: 200 });
    expect(q(10000, "instant")).toMatchObject({ bps: 200, feeCents: 200, netCents: 9800 });
    expect(q(50000, "instant")).toMatchObject({ bps: 200, feeCents: 1000 });
  });
  it("rounding is in whole cents, half a cent up, with no minimum and no fixed fee", () => {
    expect([24, 25, 74, 75, 374, 9975].map((c) => q(c).feeCents)).toEqual([0, 1, 1, 2, 7, 200]);
    expect(q(1)).toMatchObject({ feeCents: 0, netCents: 1 });
    for (const c of [1, 99, 5000, 9999, 10000, 123457]) { const x = q(c); expect(x.feeCents + x.netCents).toBe(c); }
  });
  it("a partial return gives back the same share of the fee that was actually taken, at the rate of the request", () => {
    const base = { feeCents: 200, grossCents: 9999, alreadyCollectedCents: 200 };
    expect(feeAfterPayout({ ...base, alreadyRefundedCents: 0, event: "partially_reversed", reversedGrossCents: 5000 })).toEqual({ collectCents: 0, refundCents: 100 });
    expect(feeAfterPayout({ ...base, alreadyRefundedCents: 100, event: "partially_reversed", reversedGrossCents: 5000 })).toEqual({ collectCents: 0, refundCents: 0 });
    expect(feeAfterPayout({ ...base, alreadyRefundedCents: 100, event: "returned" })).toEqual({ collectCents: 0, refundCents: 100 });
    // A return that leaves less than $100 standing does not re-price the withdrawal: the rate was fixed when the seller confirmed.
    expect(feeAfterPayout({ feeCents: 100, grossCents: 10000, alreadyCollectedCents: 100, alreadyRefundedCents: 0, event: "partially_reversed", reversedGrossCents: 2500 })).toEqual({ collectCents: 0, refundCents: 25 });
  });
  it("the seller sees the rate, the schedule and, under $100, what $100 would cost, before confirming", () => {
    expect(feeDisclosure(q(9999), live)).toEqual({ amount: "$99.99", fee: "$2.00", net: "$97.99", method: "standard", rate: "2%", schedule: feeScheduleText(live), note: "Withdrawals of $100.00 or more are charged 1% instead of 2%. For example, $100.00 would cost $1.00." });
    const at = feeDisclosure(q(10000), live)!; expect(at).toMatchObject({ fee: "$1.00", net: "$99.00", rate: "1%" }); expect(at.note).toBeUndefined();
    expect(feeDisclosure(q(5000, "instant"), live)!.note).toBeUndefined();
    expect(feeScheduleText(live)).toBe("Standard withdrawals under $100.00: 2%. Standard withdrawals of $100.00 or more: 1%. Instant withdrawals: 2%. The fee is calculated on the amount you ask to withdraw. There is no minimum fee and no fixed fee.");
  });
  it("a schedule with half a tier is invalid, and the earlier flat draft still reads as one rate", () => {
    expect(validPolicy({ ...live, standardSmallBelowCents: null })).toBe(false);
    expect(validPolicy({ ...live, standardSmallBelowCents: 0 })).toBe(false);
    const flat = WITHDRAWAL_FEE_POLICIES.find((p) => p.version === "wf-draft-1")!;
    expect([validPolicy(flat), policyBps(flat, "standard", 500), feeTier(flat, "standard", 500)]).toEqual([true, 100, "standard"]);
  });
  it("the Owner's accounting line names the tier and the rate", () => {
    const c: FeeCharge = { requestId: "r", sellerId: "s", environment: "sandbox", policyVersion: "wf-draft-2", method: "standard", grossCents: 9999, feeCents: 200, netCents: 9799, state: "collected", collectedCents: 200, refundedCents: 0, createdAt: "2027-02-01T00:00:00Z" };
    expect(feeAccountingRow(c)).toMatchObject({ tier: "standard_small", rateBps: 200, balanced: true });
    expect(feeAccountingRow({ ...c, grossCents: 10000, feeCents: 100, netCents: 9900, collectedCents: 100 })).toMatchObject({ tier: "standard", rateBps: 100 });
    expect(feeAccountingRow({ ...c, method: "instant" })).toMatchObject({ tier: "instant" });
  });
  it("the database change is prepared, not installed: no migration carries it", () => {
    const sql = readFileSync("release-candidates/withdrawal-fee-reserve/tiered-standard/schema.sql", "utf8");
    expect(sql).toContain("values ('wf-draft-2', 100, 200, 10000, 200,");
    expect(sql).toContain("_gross_cents < p.standard_small_below_cents");
  });
});
