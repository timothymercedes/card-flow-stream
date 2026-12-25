import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { documentExpiry, idRetryReason, pickupGate, pickupLiveCreditCap, pickupPlatformShare, pickupSellerNet, pickupSellerTakeBack, pickupSettleHere } from "@/lib/pickupRelease";

const settle = vi.hoisted(() => ({ open: true }));
vi.mock("@/lib/pickupRelease.server", () => ({ pickupSettleOpen: async () => settle.open, pickupStartOpen: async () => true }));

describe("Local Pickup: real payments only where the Owner opened them, test payments only on the test copy", () => {
  it("the live site takes a real pickup payment only once the Owner opened it, and never a test one", () => {
    expect(pickupGate("live", { released: false, testBackend: false })).toEqual({ environment: "live", open: false });
    expect(pickupGate("live", { released: true, testBackend: false })).toEqual({ environment: "live", open: true });
    expect(pickupGate("live", { released: true, testBackend: true })).toEqual({ environment: "live", open: false });
  });
  it("every other address offers test payments only, and only on the separate test copy", () => {
    expect(pickupGate("test", { released: true, testBackend: false })).toEqual({ environment: "sandbox", open: false });
    expect(pickupGate("test", { released: false, testBackend: true })).toEqual({ environment: "sandbox", open: true });
  });
  it("a payment already made is settled wherever its kind belongs, whatever the switch says", () => {
    expect(pickupSettleHere("live", { liveSite: true, testBackend: false })).toBe(true);
    expect(pickupSettleHere("live", { liveSite: false, testBackend: false })).toBe(false);
    expect(pickupSettleHere("live", { liveSite: true, testBackend: true })).toBe(false);
    expect(pickupSettleHere("sandbox", { liveSite: false, testBackend: true })).toBe(true);
    expect(pickupSettleHere("sandbox", { liveSite: true, testBackend: false })).toBe(false);
  });
});

describe("Local Pickup: the seller is paid like a Marketplace sale", () => {
  it("PullBid Live keeps the card amount minus the seller's earnings (commission, protection fee, card processing, tax)", () => {
    // $50.00 item, $2.50 commission, $1.00 protection fee, $1.90 card processing, $4.38 tax: card pays $57.28, seller earns $47.50.
    expect(pickupPlatformShare(5728, 4750)).toBe(978);
    expect(pickupPlatformShare(4000, 4750)).toBeNull();
    expect(pickupPlatformShare(5728, 0)).toBeNull();
  });
  it("wallet credit on a real pickup covers the buyer's fee and tax only", () => {
    expect(pickupLiveCreditCap(100, 438)).toBe(538);
    expect(pickupLiveCreditCap(0, 0)).toBe(0);
  });
  it("a refund takes back exactly the seller's share of the refunded item price", () => {
    const sale = { commissionCents: 250, merchandiseCents: 5000, refundedMerchandiseCents: 0 };
    expect(pickupSellerNet(250, 5000, 0)).toBe(4750);
    expect(pickupSellerTakeBack(sale, 2000)).toBe(1900);
    expect(pickupSellerTakeBack(sale, 5000)).toBe(4750);
    // A second partial refund never takes back more than what is left with the seller.
    expect(pickupSellerTakeBack({ ...sale, refundedMerchandiseCents: 2000 }, 3000)).toBe(2850);
    expect(pickupSellerTakeBack(sale, 0)).toBe(0);
  });
});

type Call = [string, unknown];
function fakeCheckoutDb(row: Record<string, unknown>, calls: Call[]) {
  return {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }) }),
    rpc: async (fn: string, args: unknown) => { calls.push([`db.${fn}`, args]); return { data: { already: false }, error: null }; },
  };
}
const paidLive = { environment: "live", commission_cents: 250, status: "paid", payment_reference: "pi_1", merchandise_cents: 5000, protection_fee_cents: 100, processing_fee_cents: 190,
  refunded_merchandise_cents: 0, refunded_fee_cents: 0, refunded_processing_cents: 0, tax_cents: 438, refunded_tax_cents: 0, tax_transaction_reference: null, total_cents: 5728, credit_applied_cents: 0, restored_credit_cents: 0 };
function fakeStripe(calls: Call[], o: { reversalFails?: boolean } = {}) {
  return {
    paymentIntents: { retrieve: async () => ({ livemode: true, latest_charge: { transfer: "tr_1" } }) },
    transfers: { createReversal: async (id: string, p: { amount: number }) => { calls.push(["reversal", { id, amount: p.amount }]); if (o.reversalFails) throw new Error("insufficient"); return { id: "trr_1", amount: p.amount }; } },
    refunds: { create: async (p: { amount: number }) => { calls.push(["refund", p]); return { id: "re_1", status: "succeeded" }; } },
    tax: { transactions: { createReversal: async () => ({ id: "taxrev" }) } },
  };
}

describe("Local Pickup refunds on a real payment", () => {
  beforeEach(() => { settle.open = true; });
  it("takes the seller's share back first, then refunds the buyer, then records it", async () => {
    const { refundPickup } = await import("@/lib/pickupCheckout.server");
    const calls: Call[] = [];
    const r = await refundPickup(fakeCheckoutDb(paidLive, calls), fakeStripe(calls) as never, { orderId: "o1", merchandiseCents: 2000, feeCents: 0, tax: "none", reason: "partial refund agreed", key: "k1" });
    expect(r).toMatchObject({ ok: true, cardCents: 2000 });
    expect(calls.map((c) => c[0])).toEqual(["reversal", "refund", "db.pickup_checkout_refund"]);
    expect(calls[0]![1]).toEqual({ id: "tr_1", amount: 1900 });
    expect(calls[1]![1]).not.toHaveProperty("reverse_transfer");
  });
  it("sends no refund and records nothing when the seller's share cannot be taken back", async () => {
    const { refundPickup } = await import("@/lib/pickupCheckout.server");
    const calls: Call[] = [];
    const r = await refundPickup(fakeCheckoutDb(paidLive, calls), fakeStripe(calls, { reversalFails: true }) as never, { orderId: "o1", merchandiseCents: 5000, feeCents: 100, tax: "all", reason: "seller did not come", key: "k2" });
    expect(r.ok).toBe(false);
    expect(calls.map((c) => c[0])).toEqual(["reversal"]);
  });
  it("a refund of the buyer's fee alone takes nothing from the seller", async () => {
    const { refundPickup } = await import("@/lib/pickupCheckout.server");
    const calls: Call[] = [];
    await refundPickup(fakeCheckoutDb(paidLive, calls), fakeStripe(calls) as never, { orderId: "o1", merchandiseCents: 0, feeCents: 100, tax: "none", reason: "fee returned by staff", key: "k3" });
    expect(calls.map((c) => c[0])).toEqual(["refund", "db.pickup_checkout_refund"]);
  });
  it("is refused where that kind of payment does not belong (a real refund from a preview)", async () => {
    settle.open = false;
    const { refundPickup } = await import("@/lib/pickupCheckout.server");
    const calls: Call[] = [];
    const r = await refundPickup(fakeCheckoutDb(paidLive, calls), fakeStripe(calls) as never, { orderId: "o1", merchandiseCents: 100, feeCents: 0, tax: "none", reason: "tried from a preview", key: "k4" });
    expect(r.ok).toBe(false);
    expect(calls).toEqual([]);
  });
});

describe("Local Pickup checkout code", () => {
  const server = readFileSync("src/lib/pickupCheckout.server.ts", "utf8");
  const fns = readFileSync("src/lib/pickupCheckout.functions.ts", "utf8");
  it("never names a payment account itself: the address decides", () => {
    expect(fns).not.toMatch(/createStripeClient\("(sandbox|live)"\)/);
    expect(fns).not.toMatch(/environment: "(sandbox|live)"/);
    expect(server).not.toMatch(/createStripeClient\("(sandbox|live)"\)/);
  });
  it("a real payment sends the seller's earnings to the seller's own account, and the session must be of the right kind", () => {
    expect(server).toMatch(/application_fee_amount: platformShare, transfer_data: \{ destination: sellerAccount \}/);
    expect(server).toMatch(/session\.livemode !== \(p\.environment === "live"\)/);
    expect(server).toMatch(/verifyConnectOwner\(stripe, sellerAccount/);
  });
  it("the checkout page shows the test card hint only for a test payment", () => {
    const page = readFileSync("src/routes/pickup_.checkout.$listingId.tsx", "utf8");
    expect(page).toMatch(/environment === "sandbox" && <p[^>]*>\{tx\("Test mode/);
    expect(page).not.toMatch(/useCheckoutEnvironment/);
  });
});

describe("Local Pickup ID check", () => {
  const user = "11111111-1111-1111-1111-111111111111";
  function idDb(o: { start?: { data?: unknown; error?: { message: string; code?: string } }; valid?: boolean; latest?: Record<string, unknown> | null }, calls: Call[]) {
    return {
      rpc: async (fn: string, args: unknown) => {
        calls.push([fn, args]);
        if (fn === "pickup_identity_valid") return { data: o.valid === true, error: null };
        if (fn === "pickup_identity_check_start") return o.start?.error ? { data: null, error: o.start.error } : { data: o.start?.data ?? { check_id: "chk_1", reference: null }, error: null };
        if (fn === "pickup_identity_check_finish") return { data: { status: (args as { _outcome: string })._outcome }, error: null };
        return { data: true, error: null };
      },
      from: () => { const q: any = { select: () => q, eq: () => q, order: () => q, limit: () => q, maybeSingle: async () => ({ data: o.latest ?? null, error: null }) }; return q; },
    };
  }
  const provider = (session: Record<string, unknown>, calls: Call[]) => ({ identity: { verificationSessions: {
    create: async (p: unknown, opt: unknown) => { calls.push(["stripe.create", { p, opt }]); return { id: "vs_1", status: "requires_input", livemode: true, url: "https://verify.example/vs_1", metadata: {}, ...session }; },
    retrieve: async (id: string) => { calls.push(["stripe.retrieve", id]); return { id, livemode: true, metadata: { user_id: user, pickup_identity_check: "chk_1" }, url: "https://verify.example/vs_1", ...session }; },
  } } });

  it("starts a document check with a matching live selfie, tied to the member, and saves the provider's reference", async () => {
    const { startIdentityCheck } = await import("@/lib/pickupIdentity.server");
    const calls: Call[] = [];
    const r = await startIdentityCheck(idDb({}, calls), provider({}, calls) as never, "live", { userId: user, returnUrl: "https://pullbidlive.com/pickup?tab=mine" });
    expect(r).toEqual({ ok: true, state: "open", reason: null, url: "https://verify.example/vs_1" });
    const created = calls.find((c) => c[0] === "stripe.create")![1] as any;
    expect(created.p).toMatchObject({ type: "document", options: { document: { require_live_capture: true, require_matching_selfie: true } }, metadata: { user_id: user, pickup_identity_check: "chk_1" } });
    expect(created.opt).toEqual({ idempotencyKey: "pickup_id_chk_1" });
    expect(calls.at(-1)).toEqual(["pickup_identity_check_attach", { _check: "chk_1", _reference: "vs_1" }]);
  });
  it("starts nothing at the provider (so nothing is billed) while ID checks are closed, at the limit, or already verified", async () => {
    const { startIdentityCheck } = await import("@/lib/pickupIdentity.server");
    for (const [message, state] of [["PICKUP_ID_CHECKS_CLOSED: ID checks are not open yet", "closed"], ["PICKUP_ID_CHECK_LIMIT: too many failed ID checks in the last 30 days", "limit"], ["PICKUP_ID_ALREADY_VERIFIED: your ID is already verified", "verified"]] as const) {
      const calls: Call[] = [];
      const r = await startIdentityCheck(idDb({ start: { error: { message } } }, calls), provider({}, calls) as never, "live", { userId: user, returnUrl: "x" });
      expect(r).toMatchObject({ ok: true, state });
      expect(calls.some((c) => c[0].startsWith("stripe."))).toBe(false);
    }
  });
  it("refuses a provider session of the wrong kind (a test session for a real check)", async () => {
    const { startIdentityCheck } = await import("@/lib/pickupIdentity.server");
    const calls: Call[] = [];
    const r = await startIdentityCheck(idDb({}, calls), provider({ livemode: false }, calls) as never, "live", { userId: user, returnUrl: "x" });
    expect(r.ok).toBe(false);
    expect(calls.some((c) => c[0] === "pickup_identity_check_attach")).toBe(false);
  });
  const started = { id: "chk_1", user_id: user, reference: "vs_1", status: "started", failure_code: null };
  it("records a pass with the document's expiry date, read from the provider and never from the browser", async () => {
    const { identityCheckState } = await import("@/lib/pickupIdentity.server");
    const calls: Call[] = [];
    const r = await identityCheckState(idDb({ latest: started }, calls), provider({ status: "verified", last_verification_report: { document: { expiration_date: { day: 3, month: 9, year: 2031 } } } }, calls) as never, "live", user);
    expect(r).toMatchObject({ ok: true, state: "verified" });
    expect(calls.at(-1)).toEqual(["pickup_identity_check_finish", { _reference: "vs_1", _outcome: "verified", _document_expires_on: "2031-09-03", _failure_code: null }]);
  });
  it("records a failed check with its reason and tells the member in plain words", async () => {
    const { identityCheckState } = await import("@/lib/pickupIdentity.server");
    const calls: Call[] = [];
    const r = await identityCheckState(idDb({ latest: started }, calls), provider({ status: "requires_input", last_error: { code: "selfie_face_mismatch" } }, calls) as never, "live", user);
    expect(r).toMatchObject({ ok: true, state: "retry", reason: "The selfie didn't match the photo on your ID." });
    expect(calls.at(-1)![1]).toMatchObject({ _outcome: "failed", _failure_code: "selfie_face_mismatch" });
  });
  it("never records a result from a session that belongs to someone else", async () => {
    const { identityCheckState } = await import("@/lib/pickupIdentity.server");
    const calls: Call[] = [];
    const r = await identityCheckState(idDb({ latest: started }, calls), provider({ status: "verified", metadata: { user_id: "someone-else", pickup_identity_check: "chk_1" } }, calls) as never, "live", user);
    expect(r.ok).toBe(false);
    expect(calls.some((c) => c[0] === "pickup_identity_check_finish")).toBe(false);
  });
  it("reads the expiry date strictly and explains unknown failure codes generally", () => {
    expect(documentExpiry({ day: 31, month: 2, year: 2030 })).toBeNull();
    expect(documentExpiry({ day: 1, month: 12, year: 2029 })).toBe("2029-12-01");
    expect(documentExpiry(null)).toBeNull();
    expect(idRetryReason("something_new")).toBe("The ID check couldn't be completed.");
  });
});
