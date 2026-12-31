// The withdrawal fee workflow end to end against a made-up provider and an in-memory copy of the database steps.
// Nothing here talks to Stripe or the real database, and no real collector exists anywhere in the app.
import { describe, expect, it } from "vitest";
import { acceptFeeQuote, applyPayoutToFee, collectKey, feeAccountingRow, feeReceipt, payoutPlan, readFeeCharge, refundKey, FEE_COLLECTION_TIME_LIMIT_MS, type CollectorAnswer, type FeeCharge, type FeeCollector, type FeeDb } from "@/lib/withdrawalFeeWorkflow";
import { feeHold, settleWithdrawalFee, type SenderDeps } from "@/lib/withdrawalSender.server";

type Row = { payout_request_id: string; seller_id: string; environment: string; policy_version: string; method: string; gross_cents: number; fee_cents: number; net_cents: number; state: string; collected_cents: number; refunded_cents: number; created_at: string };
function world(opts: { bps?: number; gross?: number; createdAt?: string } = {}) {
  const bps = opts.bps ?? 100, gross = opts.gross ?? 10000;
  const charges = new Map<string, Row>(), ledger = new Map<string, { kind: string; cents: number; ref: string }>(), alerts: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  const fee = Math.floor((gross * bps + 5000) / 10000);
  const db: FeeDb = {
    from: (t: string) => t === "financial_integrity_alerts"
      ? { insert: async (r: unknown) => { alerts.push(r); return { error: null }; } }
      : { select: () => ({ eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: charges.get(id) ?? null, error: null }) }) }) },
    rpc: async (fn: string, a: any = {}) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      if (fn === "withdrawal_fee_attach") {
        const had = charges.get(a._request);
        if (had) return { data: { ok: had.fee_cents === a._seen_fee_cents && had.net_cents === a._seen_net_cents, reason: "already_attached", fee_cents: had.fee_cents, net_cents: had.net_cents, policy_version: had.policy_version }, error: null };
        const version = fee ? "wf-1" : "none";
        if (a._seen_version !== version || a._seen_fee_cents !== fee || a._seen_net_cents !== gross - fee) return { data: { ok: false, reason: "stale_quote" }, error: null };
        if (fee) charges.set(a._request, { payout_request_id: a._request, seller_id: a._seller, environment: a._environment, policy_version: version, method: a._method, gross_cents: gross, fee_cents: fee, net_cents: gross - fee, state: "pending", collected_cents: 0, refunded_cents: 0, created_at: opts.createdAt ?? new Date().toISOString() });
        return { data: { ok: true, fee_cents: fee, net_cents: gross - fee, policy_version: version, recorded: fee > 0 }, error: null };
      }
      if (fn === "withdrawal_fee_settle") {
        const c = charges.get(a._request); if (!c) return { data: { ok: true, fee: "none" }, error: null };
        if (a._event === "paid") {
          if (c.state !== "pending") return { data: { ok: c.state !== "void", fee: "unchanged" }, error: null };
          if (!ledger.has("fee:" + a._request)) ledger.set("fee:" + a._request, { kind: "fee_collected", cents: c.fee_cents, ref: a._provider_ref });
          c.state = "collected"; c.collected_cents = c.fee_cents; return { data: { ok: true, fee: "collected" }, error: null };
        }
        const out = c.collected_cents - c.refunded_cents; let owed = out;
        if (a._event === "partially_reversed") {
          if (c.state === "void" || c.state === "pending") return { data: { ok: false, reason: "provider_mismatch" }, error: null };
          owed = Math.min(out, Math.max(0, Math.floor((c.fee_cents * Math.min(a._reversed_gross_cents, c.gross_cents)) / c.gross_cents) - c.refunded_cents));
        }
        if (owed > 0) { const k = `fee-refund:${a._request}:${c.refunded_cents + owed}`; if (ledger.has(k)) return { data: { ok: true, fee: "unchanged" }, error: null }; ledger.set(k, { kind: "fee_refunded", cents: -owed, ref: a._provider_ref }); }
        c.refunded_cents += owed;
        c.state = a._event !== "partially_reversed" ? (c.collected_cents === 0 ? "void" : "refunded") : c.refunded_cents >= c.fee_cents ? "refunded" : c.refunded_cents > 0 ? "partially_refunded" : c.state;
        return { data: { ok: true, fee: owed > 0 ? "refunded" : "unchanged", cents: owed }, error: null };
      }
      if (fn === "payout_reserve_record_cost") { const k = "provider:" + a._provider_ref; const added = !ledger.has(k); if (added) ledger.set(k, { kind: a._kind, cents: -a._amount_cents, ref: a._provider_ref }); return { data: { ok: true, added }, error: null }; }
      return { data: null, error: { message: "unknown step " + fn } };
    },
  };
  return { db, charges, ledger, alerts, fee, gross };
}
/** The made-up provider: remembers every retry key, so a repeated request never takes or returns money twice. */
function mockCollector(script: Partial<Record<"collect" | "refund", CollectorAnswer[]>> = {}) {
  const moved = new Map<string, number>(), calls: string[] = [];
  const step = (kind: "collect" | "refund") => async (i: { cents: number; idempotencyKey: string }): Promise<CollectorAnswer> => {
    calls.push(`${kind}:${i.idempotencyKey}`);
    const next = script[kind]?.shift();
    if (next && next.status !== "succeeded") return next;
    if (!moved.has(i.idempotencyKey)) moved.set(i.idempotencyKey, kind === "collect" ? i.cents : -i.cents);
    return next ?? { status: "succeeded", ref: `mock_${kind}_${i.idempotencyKey}` };
  };
  const c: FeeCollector = { method: "mock", collect: step("collect"), refund: step("refund") };
  return { c, calls, heldCents: () => [...moved.values()].reduce((a, b) => a + b, 0) };
}
const accept = (w: ReturnType<typeof world>, over: Partial<Parameters<typeof acceptFeeQuote>[1]> = {}) => acceptFeeQuote(w.db, { requestId: "r1", sellerId: "s1", environment: "sandbox", method: "standard", instantEligible: false, seen: { policyVersion: w.fee ? "wf-1" : "none", feeCents: w.fee, netCents: w.gross - w.fee }, acceptedAgreementVersion: "sa-9", policyAgreementVersion: "sa-9", ...over });
const paid = { status: "paid" as const, payoutId: "po_1", account: "acct_1" };

describe("withdrawal fee workflow: quote, acceptance and what is sent", () => {
  it("a fee is attached only for a seller who accepted the agreement version that discloses it", async () => {
    const w = world();
    expect(await accept(w, { acceptedAgreementVersion: "sa-8" })).toEqual({ ok: false, reason: "agreement_not_accepted" });
    expect(await accept(w, { policyAgreementVersion: null })).toEqual({ ok: false, reason: "agreement_not_accepted" });
    expect(w.charges.size).toBe(0);
    expect(await accept(w)).toMatchObject({ ok: true, feeCents: 100, netCents: 9900, policyVersion: "wf-1", recorded: true });
  });
  it("figures that differ from the server's are refused and nothing is recorded; a repeat with the same figures is harmless", async () => {
    const w = world();
    expect(await accept(w, { seen: { policyVersion: "wf-1", feeCents: 99, netCents: 9901 } })).toEqual({ ok: false, reason: "stale_quote" });
    expect(w.charges.size).toBe(0);
    await accept(w); expect(await accept(w)).toMatchObject({ ok: true, recorded: true }); expect(w.charges.size).toBe(1);
  });
  it("with no fee the full amount is sent exactly as today, and no agreement is needed", async () => {
    const w = world({ bps: 0 });
    expect(await accept(w, { acceptedAgreementVersion: null, policyAgreementVersion: null })).toMatchObject({ ok: true, feeCents: 0, recorded: false });
    expect(payoutPlan(null, 10000, false)).toEqual({ action: "send", cents: 10000, feeCents: 0 });
  });
  it("with a fee the net amount is sent, and only once collection is connected", async () => {
    const w = world(); await accept(w); const c = (await readFeeCharge(w.db, "r1"))!;
    expect(payoutPlan(c, 10000, true)).toEqual({ action: "send", cents: 9900, feeCents: 100 });
    expect(payoutPlan(c, 10000, false)).toEqual({ action: "hold", reason: "fee_collection_not_connected" });
    expect(payoutPlan(c, 9000, true)).toEqual({ action: "hold", reason: "fee_record_mismatch" });
    expect(payoutPlan({ ...c, state: "void" }, 10000, true)).toEqual({ action: "hold", reason: "fee_closed" });
    expect(payoutPlan({ ...c, feeCents: 10000, netCents: 0 }, 10000, true)).toEqual({ action: "hold", reason: "owner_exception_required" });
  });
  it("the sender holds a withdrawal that has a fee attached, and sends every other one", async () => {
    const w = world(); const deps = { db: w.db } as unknown as SenderDeps;
    expect(await feeHold(deps, "r1")).toBeNull();
    await accept(w);
    expect(await feeHold(deps, "r1")).toBe("fee_collection_not_connected");
    expect(await feeHold({ db: { from: () => { throw new Error("no table"); } } } as unknown as SenderDeps, "r1")).toBeNull();
  });
});

describe("withdrawal fee workflow: collection, retries and the reserve", () => {
  it("the fee is collected once when the payout is paid, however often the report repeats, and Stripe's actual cost is recorded once", async () => {
    const w = world(); await accept(w);
    const m = mockCollector({ collect: [{ status: "succeeded", ref: "fee_1", providerCostCents: 50, providerCostRef: "txn_cost_1" }] });
    for (let i = 0; i < 3; i++) await applyPayoutToFee({ db: w.db, collector: m.c }, "r1", paid);
    expect(m.calls).toEqual([`collect:${collectKey("r1")}`]);
    expect(m.heldCents()).toBe(100);
    expect([...w.ledger.values()].map((l) => [l.kind, l.cents])).toEqual([["fee_collected", 100], ["provider_standard_payout", -50]]);
    expect(w.charges.get("r1")).toMatchObject({ state: "collected", collected_cents: 100 });
  });
  it("an unclear answer decides nothing; the retry reuses the same key and takes the fee once", async () => {
    const w = world(); await accept(w);
    const m = mockCollector({ collect: [{ status: "uncertain", reason: "timeout" }] });
    expect(await applyPayoutToFee({ db: w.db, collector: m.c }, "r1", paid)).toMatchObject({ outcome: "retry" });
    expect(w.charges.get("r1")!.state).toBe("pending"); expect(w.ledger.size).toBe(0);
    expect(await applyPayoutToFee({ db: w.db, collector: m.c }, "r1", paid)).toMatchObject({ outcome: "collected", cents: 100 });
    expect(new Set(m.calls).size).toBe(1); expect(m.heldCents()).toBe(100);
  });
  it("a provider that throws is treated as unclear, not as a refusal", async () => {
    const w = world(); await accept(w);
    const c: FeeCollector = { method: "mock", collect: async () => { throw new Error("socket"); }, refund: async () => { throw new Error("socket"); } };
    expect(await applyPayoutToFee({ db: w.db, collector: c }, "r1", paid)).toMatchObject({ outcome: "retry" });
  });
  it("a refusal, or no answer within the time limit, goes to the Owner and no fee is counted", async () => {
    const w = world(); await accept(w);
    expect(await applyPayoutToFee({ db: w.db, collector: mockCollector({ collect: [{ status: "refused", reason: "insufficient_funds" }] }).c }, "r1", paid)).toMatchObject({ outcome: "needs_owner", reason: "provider_refused" });
    const late = () => Date.now() + FEE_COLLECTION_TIME_LIMIT_MS + 1000;
    expect(await applyPayoutToFee({ db: w.db, collector: mockCollector({ collect: [{ status: "uncertain", reason: "timeout" }] }).c, now: late }, "r1", paid)).toMatchObject({ outcome: "needs_owner", reason: "time_limit" });
    expect(w.alerts).toHaveLength(2); expect(w.ledger.size).toBe(0); expect(w.charges.get("r1")!.state).toBe("pending");
  });
  it("without a connected collection method a paid payout never counts a fee", async () => {
    const w = world(); await accept(w);
    expect(await applyPayoutToFee({ db: w.db, collector: null }, "r1", paid)).toMatchObject({ outcome: "needs_owner", reason: "fee_collection_not_connected" });
    expect(w.ledger.size).toBe(0);
  });
  it("the live sender never marks a fee collected on a paid payout: it alerts the Owner instead", async () => {
    const w = world(); await accept(w);
    await settleWithdrawalFee({ db: w.db } as unknown as SenderDeps, "r1", { id: "po_1", amount: 9900, currency: "usd", status: "paid", livemode: false });
    expect(w.charges.get("r1")!.state).toBe("pending"); expect(w.ledger.size).toBe(0); expect(w.alerts).toHaveLength(1);
  });
  it("a withdrawal with no fee attached is untouched", async () => {
    const w = world();
    expect(await applyPayoutToFee({ db: w.db, collector: mockCollector().c }, "r1", paid)).toEqual({ outcome: "no_fee" });
  });
});

describe("withdrawal fee workflow: failure, return and rollback", () => {
  it("a payout that fails, is cancelled or is never sent costs the seller nothing", async () => {
    for (const status of ["failed", "canceled", "not_sent"] as const) {
      const w = world(); await accept(w); const m = mockCollector();
      expect(await applyPayoutToFee({ db: w.db, collector: m.c }, "r1", { ...paid, status })).toEqual({ outcome: "void" });
      expect(m.calls).toEqual([]); expect(w.ledger.size).toBe(0); expect(w.charges.get("r1")!.state).toBe("void");
    }
  });
  it("a paid payout that comes back returns the whole fee once, through the provider first", async () => {
    const w = world(); await accept(w); const m = mockCollector(); const deps = { db: w.db, collector: m.c };
    await applyPayoutToFee(deps, "r1", paid);
    for (let i = 0; i < 2; i++) await applyPayoutToFee(deps, "r1", { ...paid, status: "returned" });
    expect(m.calls).toEqual([`collect:${collectKey("r1")}`, `refund:${refundKey("r1", 100)}`]);
    expect(m.heldCents()).toBe(0);
    expect([...w.ledger.values()].reduce((a, l) => a + l.cents, 0)).toBe(0);
    expect(w.charges.get("r1")).toMatchObject({ state: "refunded", refunded_cents: 100 });
  });
  it("a refund the provider has not confirmed is not recorded as returned", async () => {
    const w = world(); await accept(w); const m = mockCollector({ refund: [{ status: "uncertain", reason: "timeout" }] }); const deps = { db: w.db, collector: m.c };
    await applyPayoutToFee(deps, "r1", paid);
    expect(await applyPayoutToFee(deps, "r1", { ...paid, status: "returned" })).toMatchObject({ outcome: "retry", cents: 100 });
    expect(w.charges.get("r1")).toMatchObject({ state: "collected", refunded_cents: 0 });
    expect(await applyPayoutToFee(deps, "r1", { ...paid, status: "returned" })).toMatchObject({ outcome: "refunded", cents: 100 });
    expect(m.heldCents()).toBe(0);
  });
  it("a partial reversal returns the same share of the fee, then the rest, never more than was taken", async () => {
    const w = world(); await accept(w); const m = mockCollector(); const deps = { db: w.db, collector: m.c };
    await applyPayoutToFee(deps, "r1", paid);
    expect(await applyPayoutToFee(deps, "r1", { ...paid, status: "partially_reversed", reversedGrossCents: 2500 })).toMatchObject({ outcome: "refunded", cents: 25 });
    expect(await applyPayoutToFee(deps, "r1", { ...paid, status: "partially_reversed", reversedGrossCents: 2500 })).toMatchObject({ outcome: "unchanged" });
    expect(await applyPayoutToFee(deps, "r1", { ...paid, status: "returned" })).toMatchObject({ outcome: "refunded", cents: 75 });
    expect(m.heldCents()).toBe(0); expect(w.charges.get("r1")).toMatchObject({ state: "refunded", refunded_cents: 100 });
  });
});

describe("withdrawal fee workflow: seller receipt and Owner accounting", () => {
  const c: FeeCharge = { requestId: "r1", sellerId: "s1", environment: "sandbox", policyVersion: "wf-1", method: "standard", grossCents: 374, feeCents: 4, netCents: 370, state: "pending", collectedCents: 0, refundedCents: 0, createdAt: new Date().toISOString() };
  it("the receipt shows requested, fee and deposit, and says a fee is charged only once it really was", () => {
    expect(feeReceipt(c)).toMatchObject({ requested: "$3.74", fee: "$0.04", deposited: "$3.70", feeKept: "$0.00", feeReturned: null });
    expect(feeReceipt(c).status).toMatch(/not charged yet/);
    expect(feeReceipt({ ...c, state: "collected", collectedCents: 4 })).toMatchObject({ status: "Fee charged.", feeKept: "$0.04" });
    expect(feeReceipt({ ...c, state: "refunded", collectedCents: 4, refundedCents: 4 })).toMatchObject({ feeReturned: "$0.04", feeKept: "$0.00" });
  });
  it("the Owner's line always adds up", () => {
    expect(feeAccountingRow({ ...c, state: "partially_refunded", collectedCents: 4, refundedCents: 1 })).toMatchObject({ agreedFeeCents: 4, keptCents: 3, balanced: true });
    expect(feeAccountingRow({ ...c, netCents: 371 }).balanced).toBe(false);
  });
});
