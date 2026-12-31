// Owner's revised proposal (Dec 31 2026 18:41 UTC): standard $1.00 flat under $20.00,
// 2% from $20.00 through $99.99, 1% from $100.00; instant 2%. Proposal only: nothing can charge.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { FEE_POLICY_VERSION_SETTING, INSTANT_AVAILABLE_SETTING, INSTANT_FEE_SETTING, STANDARD_FEE_SETTING, WITHDRAWAL_FEE_POLICIES, feeAfterPayout, feeDisclosure, feeForGross, feeScheduleText, feeTier, policyBps, policyRate, quoteWithdrawal, validPolicy, withdrawalFeeState, type FeePolicy } from "@/lib/withdrawalFee";
import { feeAccountingRow, type FeeCharge } from "@/lib/withdrawalFeeWorkflow";

const draft = WITHDRAWAL_FEE_POLICIES[0]!;
const live: FeePolicy = { ...draft, version: "wf-test-3", approved: true, agreementVersion: "sa-test", collectionMethod: "test", effectiveAt: "2027-01-01T00:00:00Z" };
const state = withdrawalFeeState({ [FEE_POLICY_VERSION_SETTING]: "wf-test-3", [STANDARD_FEE_SETTING]: "true", [INSTANT_AVAILABLE_SETTING]: "true", [INSTANT_FEE_SETTING]: "true" }, Date.parse("2027-02-01T00:00:00Z"), [live]);
const q = (grossCents: number, method: "standard" | "instant" = "standard") => { const r = quoteWithdrawal({ grossCents, method, state }); if (!r.ok) throw new Error(r.reason); return r.quote; };

describe("revised withdrawal fee schedule (proposal)", () => {
  it("is an unapproved draft with integer-cent thresholds, so all switches remain off", () => {
    expect(draft).toMatchObject({ version: "wf-draft-3", standardBps: 100, standardSmallBps: 200, standardSmallBelowCents: 10000, standardFlatFeeCents: 100, standardFlatBelowCents: 2000, instantBps: 200, approved: false });
    const s = withdrawalFeeState({ [FEE_POLICY_VERSION_SETTING]: "wf-draft-3", [STANDARD_FEE_SETTING]: "true", [INSTANT_AVAILABLE_SETTING]: "true", [INSTANT_FEE_SETTING]: "true" }, Date.now());
    expect([s.standardFeeOn, s.instantAvailable, s.instantFeeOn]).toEqual([false, false, false]);
    expect(quoteWithdrawal({ grossCents: 100, method: "standard", state: s })).toMatchObject({ ok: true, quote: { feeCents: 0, netCents: 100, policyVersion: "none" } });
  });

  it("uses $19.99 / $20.00 / $99.99 / $100.00 as exact boundaries", () => {
    expect(q(1999)).toMatchObject({ bps: 0, rateKind: "flat", flatFeeCents: 100, feeCents: 100, netCents: 1899 });
    expect(q(2000)).toMatchObject({ bps: 200, rateKind: "percent", feeCents: 40, netCents: 1960 });
    expect(q(9999)).toMatchObject({ bps: 200, feeCents: 200, netCents: 9799 });
    expect(q(10000)).toMatchObject({ bps: 100, feeCents: 100, netCents: 9900 });
    expect(q(10001)).toMatchObject({ bps: 100, feeCents: 100, netCents: 9901 });
    expect([policyBps(live, "standard", 2000), policyBps(live, "standard", 9999), policyBps(live, "standard", 10000)]).toEqual([200, 200, 100]);
    expect(policyRate(live, "standard", 1999)).toEqual({ kind: "flat", cents: 100 });
  });

  it("keeps optional instant at 2% at any eligible amount", () => {
    expect(q(1999, "instant")).toMatchObject({ bps: 200, feeCents: 40, netCents: 1959 });
    expect(q(10000, "instant")).toMatchObject({ bps: 200, feeCents: 200, netCents: 9800 });
    expect(q(50000, "instant")).toMatchObject({ bps: 200, feeCents: 1000 });
  });

  it("rounds percentage tiers in whole cents, half a cent up", () => {
    expect([24, 25, 74, 75, 374, 9975].map((c) => feeForGross(c, 200))).toEqual([0, 1, 1, 2, 7, 200]);
    expect(q(2025)).toMatchObject({ feeCents: 41, netCents: 1984 });
    expect(q(9975)).toMatchObject({ feeCents: 200, netCents: 9775 });
    for (const c of [101, 1999, 2000, 9999, 10000, 123457]) { const x = q(c); expect(x.feeCents + x.netCents).toBe(c); }
  });

  it("flags gross <= $1.00 and a verified provider-minimum shortfall instead of taking the whole balance", () => {
    for (const grossCents of [1, 50, 100]) {
      expect(quoteWithdrawal({ grossCents, method: "standard", state })).toEqual({ ok: false, reason: "owner_exception_required", ownerExceptionRequired: true, grossCents, feeCents: 100, netCents: grossCents - 100 });
    }
    expect(quoteWithdrawal({ grossCents: 201, method: "standard", state, providerMinimumNetCents: 200 })).toMatchObject({ ok: false, reason: "owner_exception_required", ownerExceptionRequired: true, netCents: 101 });
    expect(q(101)).toMatchObject({ feeCents: 100, netCents: 1 });
  });

  it("partial returns use the fee fixed at confirmation, including a flat-fee withdrawal", () => {
    const base = { feeCents: 100, grossCents: 1999, alreadyCollectedCents: 100 };
    expect(feeAfterPayout({ ...base, alreadyRefundedCents: 0, event: "partially_reversed", reversedGrossCents: 1000 })).toEqual({ collectCents: 0, refundCents: 50 });
    expect(feeAfterPayout({ ...base, alreadyRefundedCents: 50, event: "partially_reversed", reversedGrossCents: 1000 })).toEqual({ collectCents: 0, refundCents: 0 });
    expect(feeAfterPayout({ ...base, alreadyRefundedCents: 50, event: "returned" })).toEqual({ collectCents: 0, refundCents: 50 });
    expect(feeAfterPayout({ feeCents: 100, grossCents: 10000, alreadyCollectedCents: 100, alreadyRefundedCents: 0, event: "partially_reversed", reversedGrossCents: 2500 })).toEqual({ collectCents: 0, refundCents: 25 });
  });

  it("discloses the flat amount, percentage rate, fee and net before confirmation", () => {
    expect(feeDisclosure(q(1999), live)).toEqual({ amount: "$19.99", fee: "$1.00", net: "$18.99", method: "standard", rate: "$1.00 flat", schedule: feeScheduleText(live), note: "Standard withdrawals from $20.00 through $99.99 are charged 2%, and $100.00 or more are charged 1%. For example, $20.00 would cost $0.40 and $100.00 would cost $1.00." });
    expect(feeDisclosure(q(2000), live)).toMatchObject({ fee: "$0.40", net: "$19.60", rate: "2%", note: "Withdrawals of $100.00 or more are charged 1% instead of 2%. For example, $100.00 would cost $1.00." });
    const at = feeDisclosure(q(10000), live)!; expect(at).toMatchObject({ fee: "$1.00", net: "$99.00", rate: "1%" }); expect(at.note).toBeUndefined();
    expect(feeDisclosure(q(5000, "instant"), live)!.note).toBeUndefined();
    expect(feeScheduleText(live)).toBe("Standard withdrawals under $20.00: $1.00 flat. Standard withdrawals from $20.00 through $99.99: 2%. Standard withdrawals of $100.00 or more: 1%. Instant withdrawals: 2%. The fee is calculated on the amount you ask to withdraw. No new minimum withdrawal amount is set by this proposal.");
  });

  it("rejects incomplete or overlapping tier definitions and keeps older drafts readable", () => {
    expect(validPolicy({ ...live, standardSmallBelowCents: null })).toBe(false);
    expect(validPolicy({ ...live, standardFlatBelowCents: null })).toBe(false);
    expect(validPolicy({ ...live, standardFlatBelowCents: 10000 })).toBe(false);
    const flat = WITHDRAWAL_FEE_POLICIES.find((p) => p.version === "wf-draft-1")!;
    expect([validPolicy(flat), policyBps(flat, "standard", 500), feeTier(flat, "standard", 500)]).toEqual([true, 100, "standard"]);
  });

  it("the Owner's accounting line names the tier and the actual flat or percentage rate", () => {
    const c: FeeCharge = { requestId: "r", sellerId: "s", environment: "sandbox", policyVersion: "wf-draft-3", method: "standard", grossCents: 1999, feeCents: 100, netCents: 1899, state: "collected", collectedCents: 100, refundedCents: 0, createdAt: "2027-02-01T00:00:00Z" };
    expect(feeAccountingRow(c)).toMatchObject({ tier: "standard_flat", rateBps: null, flatFeeCents: 100, balanced: true });
    expect(feeAccountingRow({ ...c, grossCents: 9999, feeCents: 200, netCents: 9799, collectedCents: 200 })).toMatchObject({ tier: "standard_small", rateBps: 200, flatFeeCents: null });
    expect(feeAccountingRow({ ...c, grossCents: 10000, feeCents: 100, netCents: 9900, collectedCents: 100 })).toMatchObject({ tier: "standard", rateBps: 100 });
    expect(feeAccountingRow({ ...c, method: "instant" })).toMatchObject({ tier: "instant" });
  });

  it("the database change is prepared, not installed: no migration carries it", () => {
    const sql = readFileSync("release-candidates/withdrawal-fee-reserve/tiered-standard/schema.sql", "utf8");
    expect(sql).toContain("values ('wf-draft-3', 100, 200, 10000, 100, 2000, 200,");
    expect(sql).toContain("fee_kind");
    expect(sql).toContain("owner_exception_required");
  });
});
