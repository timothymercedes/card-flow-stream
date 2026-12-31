// The Stripe-shaped fee adapters against a made-up Stripe. Nothing here reaches Stripe, and the app constructs none of them.
import { describe, expect, it } from "vitest";
import { accountDebitCollector, instantQuote, nativeInstantCollector, standardFeeReserved, stripeFeePort, type PayoutFeeReport, type StripeFeePort } from "@/lib/withdrawalFeeStripe.server";
import { applyPayoutToFee, collectKey, refundKey, type FeeDb } from "@/lib/withdrawalFeeWorkflow";
import { costCoveredFrom, feeForGross, payoutCostGap } from "@/lib/withdrawalFee";
import { proposedHistoricalEntries } from "@/lib/payoutFeeReserve";

function fakeStripe(o: { available?: number; instantAvailable?: number; net?: number | null; capable?: string[]; payout?: Partial<PayoutFeeReport>; failDebit?: unknown } = {}) {
  const s = { available: o.available ?? 10000, platform: 0, transfers: new Map<string, { id: string; cents: number; side: string }>(), creates: 0 };
  const port: StripeFeePort = {
    balance: async () => ({ availableCents: s.available, pendingCents: 0, instantAvailableCents: o.instantAvailable ?? 0, instant: o.net === undefined ? [] : [{ destination: "card_1", netAvailableCents: o.net }] }),
    findTransfer: async (side, _a, key) => { const t = s.transfers.get(`${side}:${key}`); return t ? { id: t.id, cents: t.cents } : null; },
    debitAccount: async (i) => { if (o.failDebit) throw o.failDebit; s.creates++; s.available -= i.cents; s.platform += i.cents; const t = { id: `tr_debit_${s.creates}`, cents: i.cents, side: "debit" }; s.transfers.set(`debit:${i.key}`, t); return t; },
    creditAccount: async (i) => { s.creates++; s.available += i.cents; s.platform -= i.cents; const t = { id: `tr_credit_${s.creates}`, cents: i.cents, side: "credit" }; s.transfers.set(`credit:${i.key}`, t); return t; },
    payoutFee: async () => ({ method: "instant", status: "paid", applicationFeeId: "fee_1", applicationFeeCents: 200, applicationFeeRefundedCents: 0, ...o.payout }),
    instantDestinations: async () => o.capable ?? ["card_1"],
  };
  return { port, s };
}
const consent = (v: string | null) => ({ accepted: async () => v, required: "debit-auth-1" });
const ask = { requestId: "r1", sellerId: "s1", account: "acct_1", cents: 100, currency: "usd" as const, idempotencyKey: collectKey("r1") };

describe("standard fee by Stripe account debit", () => {
  it("takes nothing without the seller's acceptance of the exact debit authorization version", async () => {
    for (const v of [null, "debit-auth-0"]) { const f = fakeStripe(); expect(await accountDebitCollector(f.port, consent(v)).collect(ask)).toEqual({ status: "refused", reason: "no_debit_consent" }); expect(f.s.creates).toBe(0); }
    const f = fakeStripe(); expect(await accountDebitCollector(f.port, { accepted: async () => "", required: "" }).collect(ask)).toMatchObject({ status: "refused" });
  });
  it("never debits more than the available balance, so the balance cannot go negative or reach the seller's bank", async () => {
    const f = fakeStripe({ available: 99 });
    expect(await accountDebitCollector(f.port, consent("debit-auth-1")).collect(ask)).toEqual({ status: "refused", reason: "insufficient_available_balance" });
    expect(f.s.available).toBe(99); expect(f.s.creates).toBe(0);
    const g = fakeStripe({ failDebit: { raw: { code: "balance_insufficient" } } });
    expect(await accountDebitCollector(g.port, consent("debit-auth-1")).collect(ask)).toEqual({ status: "refused", reason: "insufficient_available_balance" });
  });
  it("debits once; a late retry finds the earlier debit even when the balance has since been emptied", async () => {
    const f = fakeStripe({ available: 100 }), c = accountDebitCollector(f.port, consent("debit-auth-1"));
    const a = await c.collect(ask); expect(a).toEqual({ status: "succeeded", ref: "tr_debit_1" });
    expect(await c.collect(ask)).toEqual(a);
    expect([f.s.available, f.s.platform, f.s.creates]).toEqual([0, 100, 1]);
    expect(await c.collect({ ...ask, cents: 90 })).toEqual({ status: "refused", reason: "existing_debit_differs" });
  });
  it("an unexpected Stripe failure is left undecided for a retry, and Stripe's own cost is never guessed", async () => {
    const f = fakeStripe({ failDebit: new Error("timeout") });
    await expect(accountDebitCollector(f.port, consent("debit-auth-1")).collect(ask)).rejects.toThrow("timeout");
    const ok = await accountDebitCollector(fakeStripe().port, consent("debit-auth-1")).collect(ask);
    expect(ok).not.toHaveProperty("providerCostCents");
  });
  it("returns the fee once per returned amount", async () => {
    const f = fakeStripe(), c = accountDebitCollector(f.port, consent("debit-auth-1")); await c.collect(ask);
    const back = { ...ask, idempotencyKey: refundKey("r1", 100) };
    expect(await c.refund(back)).toEqual(await c.refund(back));
    expect([f.s.available, f.s.platform, f.s.creates]).toEqual([10000, 0, 2]);
  });
  it("a net payout is sent only while the fee is still in the seller's available balance", async () => {
    expect(await standardFeeReserved(fakeStripe({ available: 10000 }).port, "acct_1", 10000)).toEqual({ ok: true });
    expect(await standardFeeReserved(fakeStripe({ available: 9999 }).port, "acct_1", 10000)).toEqual({ ok: false, reason: "insufficient_available_balance", availableCents: 9999 });
  });
});

describe("instant fee through Stripe's own pricing", () => {
  const i = { ...ask, cents: 200, payoutId: "po_1" };
  it("accepts only the exact fee Stripe reports on the instant payout, and never moves money itself", async () => {
    const f = fakeStripe(); expect(await nativeInstantCollector(f.port).collect(i)).toEqual({ status: "succeeded", ref: "fee_1" }); expect(f.s.creates).toBe(0);
    expect(await nativeInstantCollector(fakeStripe({ payout: { applicationFeeCents: 100 } }).port).collect(i)).toEqual({ status: "refused", reason: "stripe_fee_differs:100" });
    expect(await nativeInstantCollector(fakeStripe({ payout: { applicationFeeId: null, applicationFeeCents: null } }).port).collect(i)).toEqual({ status: "refused", reason: "no_fee_reported_by_stripe" });
    expect(await nativeInstantCollector(fakeStripe({ payout: { method: "standard" } }).port).collect(i)).toEqual({ status: "refused", reason: "payout_not_instant" });
    expect(await nativeInstantCollector(fakeStripe().port).collect({ ...i, payoutId: undefined })).toEqual({ status: "refused", reason: "payout_unknown" });
  });
  it("a fee counts as returned only when Stripe's own record says so", async () => {
    expect(await nativeInstantCollector(fakeStripe().port).refund(i)).toEqual({ status: "refused", reason: "fee_not_returned_by_stripe" });
    expect(await nativeInstantCollector(fakeStripe({ payout: { applicationFeeRefundedCents: 200 } }).port).refund(i)).toEqual({ status: "succeeded", ref: "fee_1:refunded" });
  });
  it("quotes from Stripe's figures: destination, net amount, and whether Stripe's rate is the policy's", async () => {
    const fee = (c: number) => feeForGross(c, 200);
    expect(await instantQuote(fakeStripe({ instantAvailable: 10000, net: 9800 }).port, "acct_1", 5000, 100, fee)).toEqual({ eligible: true, destination: "card_1", sendCents: 4900, feeCents: 100, stripeFeeOnAllCents: 200, policyFeeOnAllCents: 200, rateMatches: true });
    expect(await instantQuote(fakeStripe({ instantAvailable: 10000, net: 9900 }).port, "acct_1", 5000, 100, fee)).toMatchObject({ eligible: true, rateMatches: false });
    expect(await instantQuote(fakeStripe({ instantAvailable: 10000 }).port, "acct_1", 5000, 100, fee)).toEqual({ eligible: false, reason: "no_instant_destination" });
    expect(await instantQuote(fakeStripe({ instantAvailable: 10000, net: 9800, capable: [] }).port, "acct_1", 5000, 100, fee)).toEqual({ eligible: false, reason: "no_instant_destination" });
    expect(await instantQuote(fakeStripe({ instantAvailable: 10000, net: null }).port, "acct_1", 5000, 100, fee)).toEqual({ eligible: false, reason: "no_native_pricing" });
    expect(await instantQuote(fakeStripe({ instantAvailable: 4000, net: 3920 }).port, "acct_1", 5000, 100, fee)).toEqual({ eligible: false, reason: "amount_above_instant_balance" });
  });
});

describe("through the fee workflow", () => {
  function db(method: "standard" | "instant", fee: number) {
    const c = { payout_request_id: "r1", seller_id: "s1", environment: "sandbox", policy_version: "wf-1", method, gross_cents: 10000, fee_cents: fee, net_cents: 10000 - fee, state: "pending", collected_cents: 0, refunded_cents: 0, created_at: new Date().toISOString() };
    const ledger: [string, number, string][] = [], alerts: unknown[] = [];
    const d: FeeDb = {
      from: (t: string) => t === "financial_integrity_alerts" ? { insert: async (r: unknown) => { alerts.push(r); return { error: null }; } } : { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: c, error: null }) }) }) },
      rpc: async (fn: string, a: any = {}) => { // eslint-disable-line @typescript-eslint/no-explicit-any
        if (fn === "withdrawal_fee_settle" && a._event === "paid" && c.state === "pending") { c.state = "collected"; c.collected_cents = c.fee_cents; ledger.push(["fee_collected", c.fee_cents, a._provider_ref]); }
        return { data: { ok: true }, error: null };
      },
    };
    return { d, c, ledger, alerts };
  }
  const paid = { status: "paid" as const, payoutId: "po_1", account: "acct_1" };
  it("standard: the reserve line carries Stripe's transfer id, and a repeat report debits nothing more", async () => {
    const w = db("standard", 100), f = fakeStripe(), collector = accountDebitCollector(f.port, consent("debit-auth-1"));
    for (let n = 0; n < 3; n++) await applyPayoutToFee({ db: w.d, collector }, "r1", paid);
    expect(w.ledger).toEqual([["fee_collected", 100, "tr_debit_1"]]); expect(f.s.platform).toBe(100);
  });
  it("standard without consent: nothing is taken, nothing is recorded, the Owner is alerted", async () => {
    const w = db("standard", 100), f = fakeStripe();
    expect(await applyPayoutToFee({ db: w.d, collector: accountDebitCollector(f.port, consent(null)) }, "r1", paid)).toMatchObject({ outcome: "needs_owner", reason: "provider_refused" });
    expect([w.ledger.length, f.s.creates, w.alerts.length]).toEqual([0, 0, 1]);
  });
  it("instant: the reserve line carries Stripe's application fee id and no second charge is made", async () => {
    const w = db("instant", 200), f = fakeStripe();
    expect(await applyPayoutToFee({ db: w.d, collector: nativeInstantCollector(f.port) }, "r1", paid)).toMatchObject({ outcome: "collected", cents: 200 });
    expect(w.ledger).toEqual([["fee_collected", 200, "fee_1"]]); expect(f.s.creates).toBe(0);
  });
});

describe("the mapping onto Stripe's SDK uses only documented calls", () => {
  it("debits with a transfer made on the seller's account to the platform, and never passes a payout fee parameter", async () => {
    const calls: [string, unknown, unknown][] = [];
    const sdk = {
      balance: { retrieve: async (p: unknown, o: unknown) => { calls.push(["balance", p, o]); return { available: [{ amount: 500, currency: "usd" }, { amount: 9, currency: "eur" }], pending: [], instant_available: [{ amount: 500, currency: "usd", net_available: [{ amount: 490, destination: "card_1" }] }] }; } },
      transfers: { create: async (p: unknown, o: unknown) => { calls.push(["transfer", p, o]); return { id: "tr_1" }; }, list: async () => ({ data: [] }) },
      payouts: { retrieve: async () => ({ method: "instant", status: "paid", application_fee: "fee_9", application_fee_amount: 10 }) },
      applicationFees: { retrieve: async () => ({ amount_refunded: 0 }) },
      accounts: { listExternalAccounts: async () => ({ data: [{ id: "card_1", available_payout_methods: ["standard", "instant"] }, { id: "ba_1", available_payout_methods: ["standard"] }] }) },
    };
    const port = stripeFeePort(sdk, "acct_platform");
    expect(await port.balance("acct_1")).toEqual({ availableCents: 500, pendingCents: 0, instantAvailableCents: 500, instant: [{ destination: "card_1", netAvailableCents: 490 }] });
    await port.debitAccount({ account: "acct_1", cents: 5, key: "wfee:r1", requestId: "r1" });
    await port.creditAccount({ account: "acct_1", cents: 5, key: "wfee-refund:r1:5", requestId: "r1" });
    expect(calls[0]).toEqual(["balance", { expand: ["instant_available.net_available"] }, { stripeAccount: "acct_1" }]);
    expect(calls[1]).toEqual(["transfer", { amount: 5, currency: "usd", destination: "acct_platform", transfer_group: "wfee:r1", metadata: { payout_request_id: "r1", purpose: "withdrawal_fee" } }, { stripeAccount: "acct_1", idempotencyKey: "wfee:r1" }]);
    expect(calls[2]).toEqual(["transfer", { amount: 5, currency: "usd", destination: "acct_1", transfer_group: "wfee-refund:r1:5", metadata: { payout_request_id: "r1", purpose: "withdrawal_fee" } }, { idempotencyKey: "wfee-refund:r1:5" }]);
    expect(JSON.stringify(calls)).not.toContain("application_fee");
    expect(await port.payoutFee("acct_1", "po_1")).toEqual({ method: "instant", status: "paid", applicationFeeId: "fee_9", applicationFeeCents: 10, applicationFeeRefundedCents: 0 });
    expect(await port.instantDestinations("acct_1")).toEqual(["card_1"]);
  });
  it("no application file constructs a Stripe fee adapter", async () => {
    const { execSync } = await import("node:child_process");
    const out = execSync("rg -l -g '*.ts' -g '*.tsx' 'from \"[^\"]*withdrawalFeeStripe\\.server\"' src || true").toString().trim().split("\n").filter(Boolean);
    expect(out).toEqual(["src/test/withdrawalFeeStripe.test.ts"]);
  });
});

describe("small withdrawals: where the fee would not cover Stripe's published price (estimate, no policy set)", () => {
  it("reports the gap without changing the fee", () => {
    expect(payoutCostGap(1000, "instant")).toMatchObject({ feeCents: 20, payoutCostCents: 50, gapCents: 30, covered: false });
    expect(payoutCostGap(2500, "instant")).toMatchObject({ feeCents: 50, covered: true });
    expect(payoutCostGap(1000, "standard")).toMatchObject({ feeCents: 100, netCents: 900, payoutCostCents: 27, debitCostCents: 2, gapCents: 0, covered: true });
    expect(payoutCostGap(374, "standard")).toMatchObject({ feeCents: 100, netCents: 274, payoutCostCents: 26, debitCostCents: 2, gapCents: 0, covered: true });
    expect(payoutCostGap(100, "standard")).toMatchObject({ feeCents: 100, netCents: 0, covered: false });
    expect(payoutCostGap(10000, "standard")).toMatchObject({ feeCents: 100, payoutCostCents: 50, debitCostCents: 2, gapCents: 0, covered: true });
    expect(costCoveredFrom("instant")).toBe(2475);
    const s = costCoveredFrom("standard")!; expect(payoutCostGap(s, "standard").covered).toBe(true); expect(payoutCostGap(s - 1, "standard").covered).toBe(false);
  });
  it("a Connect charge under an unknown name is shown to the Owner, never guessed into the reserve", () => {
    const r = proposedHistoricalEntries([{ id: "txn_x", createdAt: "2027-01-03T00:00:00Z", amountCents: -2, currency: "usd", description: "Connect (2027-01-01 - 2027-01-31): Account Debits" }], new Set());
    expect(r.proposed).toEqual([]); expect(r.unrecognizedConnect).toEqual([{ providerRef: "txn_x", description: "Connect (2027-01-01 - 2027-01-31): Account Debits", amountCents: -2 }]);
  });
});
