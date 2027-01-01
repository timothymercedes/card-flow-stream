import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { twoStepFresh, claimsOfToken, TWO_STEP_FRESH_SECONDS } from "@/lib/twoStepFresh";
import { describePayoutDestination, payoutDestinationLabel } from "@/lib/payoutDestination";
import { isPlatformPayoutBlock, withdrawalFailureText, PLATFORM_PAYOUT_BLOCK } from "@/lib/withdrawalExecution";
import { sendWithdrawal } from "@/lib/withdrawalSender.server";
import { paymentWasTaken, readTaxSales } from "@/lib/tax/taxCenterRead.server";
import { entriesFromLedger, ledgerDifferences, positionFromLedger, preLedgerEntry, realEntries, type ReserveLedgerLine } from "@/lib/shippingReserve";

const now = 1_800_000_000;

describe("bank and payout settings need a recent authenticator code", () => {
  it("accepts a code entered within 15 minutes", () => {
    expect(twoStepFresh({ aal: "aal2", amr: [{ method: "password", timestamp: now - 9000 }, { method: "totp", timestamp: now - 60 }] }, now)).toBe(true);
  });
  it("refuses an older code, a password-only sign-in and a missing record", () => {
    expect(twoStepFresh({ aal: "aal2", amr: [{ method: "totp", timestamp: now - TWO_STEP_FRESH_SECONDS - 1 }] }, now)).toBe(false);
    expect(twoStepFresh({ aal: "aal1", amr: [{ method: "password", timestamp: now }] }, now)).toBe(false);
    expect(twoStepFresh({ aal: "aal2" }, now)).toBe(false);
    expect(twoStepFresh({ aal: "aal2", amr: [{ method: "totp", timestamp: now + 3600 }] }, now)).toBe(false);
    expect(twoStepFresh(null, now)).toBe(false);
  });
  it("reads claims from a token and survives a broken one", () => {
    const token = `x.${btoa(JSON.stringify({ aal: "aal2", amr: [{ method: "totp", timestamp: now }] }))}.y`;
    expect(twoStepFresh(claimsOfToken(token), now)).toBe(true);
    expect(claimsOfToken("not-a-token")).toBeNull();
  });
  it("is checked on the server for both seller links, and staff cannot open a seller's settings", () => {
    const src = readFileSync("src/lib/stripe-connect.functions.ts", "utf8");
    const login = src.slice(src.indexOf("export const createConnectLoginLink"), src.indexOf("async function recordPayoutSettingsOpened"));
    expect(login.indexOf("assertPayoutStepUp(")).toBeGreaterThan(0);
    expect(login.indexOf("assertPayoutStepUp(")).toBeLessThan(login.indexOf("createLoginLink("));
    const update = src.slice(src.indexOf("export const createConnectUpdateLink"), src.indexOf("export const adminCreateConnectLoginLink"));
    expect(update.indexOf("assertPayoutStepUp(")).toBeLessThan(update.indexOf("accountLinks.create"));
    const admin = src.slice(src.indexOf("export const adminCreateConnectLoginLink"));
    const adminEnd = admin.indexOf("\n  });");
    expect(admin.slice(0, adminEnd)).not.toContain("createLoginLink(");
    expect(admin.slice(0, adminEnd)).toContain("Staff cannot open a seller's bank and payout settings");
    expect(readFileSync("src/routes/admin.tsx", "utf8")).not.toContain("adminCreateConnectLoginLink");
  });
});

describe("masked payout destination", () => {
  const account = { settings: { payouts: { schedule: { interval: "manual" } } }, external_accounts: { data: [
    { id: "ba_1", object: "bank_account", bank_name: "STRIPE TEST BANK", last4: "6789", routing_number: "110000000", currency: "usd", default_for_currency: true, available_payout_methods: ["standard"] },
    { id: "card_1", object: "card", brand: "Visa", last4: "4242", currency: "usd", default_for_currency: false },
  ] } };
  it("returns only the name, kind and last four digits", () => {
    const d = describePayoutDestination(account);
    expect(d).toEqual({ kind: "bank", name: "STRIPE TEST BANK", last4: "6789", schedule: "manual", instantListed: false, payoutsEnabled: false });
    expect(JSON.stringify(d)).not.toContain("110000000");
    expect(JSON.stringify(d)).not.toContain("ba_1");
    expect(payoutDestinationLabel(d)).toBe("STRIPE TEST BANK ···· 6789 (bank account)");
  });
  it("says nothing is on file rather than inventing one", () => {
    expect(payoutDestinationLabel(describePayoutDestination({ external_accounts: { data: [] } }))).toBeNull();
    expect(payoutDestinationLabel(describePayoutDestination(null))).toBeNull();
  });
  it("is confirmed with the amount before any withdrawal is requested", () => {
    const hook = readFileSync("src/hooks/useWithdrawalRequest.ts", "utf8");
    expect(hook.indexOf("if (!confirm(question))")).toBeGreaterThan(0);
    expect(hook.indexOf("if (!confirm(question))")).toBeLessThan(hook.indexOf("await requestPayoutCall("));
  });
});

describe("a provider-wide payout block", () => {
  const stored = `Not sent: ${PLATFORM_PAYOUT_BLOCK}: It's been a while since you used this payout method on connected accounts`;
  it("is explained to the seller without the provider's wording", () => {
    expect(isPlatformPayoutBlock(stored)).toBe(true);
    const text = withdrawalFailureText(stored) ?? "";
    expect(text).toContain("Your money is still in your balance");
    expect(text).not.toContain("connect_standard");
    expect(withdrawalFailureText("Not sent: No provider transfer occurred; original order was fully refunded.")).toContain("refunded");
    expect(withdrawalFailureText(null)).toBeNull();
  });
  it("makes later withdrawals wait instead of being refused one by one, with no provider call", async () => {
    const provider = { accounts: { retrieve: vi.fn() }, balance: { retrieve: vi.fn() }, payouts: { create: vi.fn(), retrieve: vi.fn(), list: vi.fn() } };
    const rpc = vi.fn(async () => ({ data: null, error: null }));
    const chain = (rows: unknown[]) => { const q: any = { select: () => q, eq: () => q, gte: () => q, ilike: () => q, limit: async () => ({ data: rows, error: null }), maybeSingle: async () => ({ data: { stripe_account_id: "acct_1" }, error: null }) }; return q; };
    const db = { rpc, from: (t: string) => chain(t === "payout_executions" ? [{ payout_request_id: "earlier" }] : []) };
    const out = await sendWithdrawal("w2", "seller-2", { db, provider, mode: "live", worker: "t" } as never);
    expect(out).toEqual({ id: "w2", outcome: "held", reason: "provider_confirmation_pending" });
    expect(provider.accounts.retrieve).not.toHaveBeenCalled();
    expect(provider.payouts.create).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith("withdrawal_note_hold", expect.objectContaining({ _id: "w2", _reason: "provider_confirmation_pending", _alert: false }));
  });
});

describe("the Shipping Reserve is protected", () => {
  it("has no server function, helper or database call that withdraws shipping money or switches withdrawals", () => {
    const code = ["src/lib/shippingReserve.functions.ts", "src/lib/shippingReserve.server.ts"].map((f) => readFileSync(f, "utf8")).join("\n");
    for (const gone of ["requestShippingReserveWithdrawal", "setShippingReserveWithdrawals", "request_shipping_reserve_withdrawal", "set_shipping_reserve_withdrawals", ".rpc(", ".insert(", ".update(", ".delete("]) expect(code).not.toContain(gone);
  });
  it("builds the reserve from ledger lines only, keeps unknown postage unknown and never offers a withdrawable amount", () => {
    const line = (id: number, order: string, kind: string, amount: number, funder = "buyer"): ReserveLedgerLine => ({ id, order_id: order, seller_id: "s", environment: "production", kind, amount_cents: amount, funder, reference: `r${id}`, note: null, actor_id: null, created_at: `2026-12-2${id}T00:00:00Z` });
    const orders = new Map([["a", { id: "a", payment_status: "paid", shipping_amount: 0.8, envelope_mailed_at: "2026-12-26T00:00:00Z", status: "delivered" }], ["b", { id: "b", payment_status: "paid", shipping_amount: 0.8, status: "pending" }]]);
    const entries = entriesFromLedger([line(1, "a", "buyer_paid", 80), line(3, "a", "postage_purchased", 78, "platform"), line(4, "b", "buyer_paid", 80)], orders);
    const a = entries.find((e) => e.orderId === "a")!, b = entries.find((e) => e.orderId === "b")!;
    expect([a.collectedCents, a.labelCostCents, a.earnedCents, b.pendingCents, b.earnedCents]).toEqual([80, 78, 2, 80, 0]);
    const position = positionFromLedger(entries, orders);
    expect(position).toMatchObject({ earnedCents: 2, expectedCents: 2, withdrawalsEnabled: false, platformAvailableCents: 0, withdrawalsPendingCents: 0 });
    const old = preLedgerEntry({ id: "c", order_number: "PB-001079", payment_status: "paid", shipping_amount: 0.8, status: "delivered", shipped_at: "2026-12-19T00:00:00Z", paid_at: "2026-12-18T21:45:00Z" });
    expect([old.collectedCents, old.labelCostCents, old.earnedCents, old.preLedger]).toEqual([80, 0, 0, true]);
    expect(realEntries([...entries, old])).toHaveLength(2); // never in a balance
    const shippedNoPostage = entriesFromLedger([line(5, "d", "buyer_paid", 80)], new Map([["d", { id: "d", payment_status: "paid", shipping_amount: 0.8, shipped_at: "2026-12-27T00:00:00Z" }]]));
    expect(ledgerDifferences(shippedNoPostage, new Map([["d", { id: "d", payment_status: "paid", shipping_amount: 0.8 }]]), [{ id: "e", order_number: "PB-9", payment_status: "paid", shipping_amount: 1 }]).map((x) => x.cents)).toEqual([100, null]);
    expect(entriesFromLedger([line(6, "f", "buyer_paid", 80), line(7, "f", "postage_purchased", 95, "platform")], new Map())[0]).toMatchObject({ shortfallCents: 15, reviewCents: 15, sellerShortfallCents: 0, earnedCents: 0 });
  });
  it("has no withdrawal control on the screen", () => {
    const ui = readFileSync("src/components/finance/ShippingReserveDashboard.tsx", "utf8");
    expect(ui).not.toContain("Request withdrawal");
    expect(ui).not.toContain("Allow Shipping Reserve withdrawals");
    expect(ui).not.toContain("Available for Owner withdrawal");
  });
});

describe("the Tax Center counts only sales where a payment was taken", () => {
  it("leaves out an order that has a paid time but no payment behind it", async () => {
    expect(paymentWasTaken({ stripe_payment_intent_id: null, stripe_charge_id: null, refunded_amount: null })).toBe(false);
    expect(paymentWasTaken({ stripe_payment_intent_id: "pi_1" })).toBe(true);
    expect(paymentWasTaken({ refunded_amount: "33.98" })).toBe(true);
    const rows: Record<string, unknown[]> = {
      orders: [
        { id: "never", amount: 10, tax_cents: 0, refunded_tax_cents: 0, paid_at: "2026-05-05T18:28:54Z", stripe_payment_intent_id: null, stripe_charge_id: null, refunded_amount: null },
        { id: "real", amount: 2.8, tax_cents: 25, refunded_tax_cents: 0, tax_state: "NY", tax_provider: "stripe_tax", paid_at: "2026-12-18T21:45:34Z", stripe_payment_intent_id: "pi_real", stripe_charge_id: null, refunded_amount: null },
      ], bazaar_orders: [], pickup_checkouts: [],
    };
    const db = { from: (t: string) => { const q: any = { select: () => q, not: () => q, gte: () => q, lt: () => q, order: () => q, range: async () => ({ data: rows[t] ?? [], error: null }) }; return q; } };
    const read = await readTaxSales(db, "2024-01-01T00:00:00Z", "2101-01-01T00:00:00Z");
    expect(read.sales.map((s) => s.saleCents)).toEqual([280]);
    expect(read.sales.reduce((n, s) => n + s.taxCents, 0)).toBe(25);
  });
});
