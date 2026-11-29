import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertBuyerCustomer, assertConnectOwner, ownedCustomers, verifyBuyerPayment, verifyConnectOwner } from "./stripeOwnership";
const state = vi.hoisted(() => ({ rows: {} as Record<string, any[]>, provider: null as any, adminReads: 0, reads: [] as string[], writes: [] as string[], failure: false }));
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => { const b: any = { middleware: () => b, inputValidator: () => b, handler: (h: any) => h }; return b; } }));
vi.mock("@tanstack/react-start/server", () => ({ getRequest: () => new Request("https://app.invalid") }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ get supabaseAdmin() { state.adminReads++; return client(false); } }));
vi.mock("./collection.functions", () => ({ computeCollectionBooks: async () => [] }));
vi.mock("@/lib/stripe.server", () => ({ getStripe: () => state.provider, calculateFees: vi.fn(), calculateTipFees: vi.fn(), promotionDurationSeconds: vi.fn(), LIVE_BUYER_FEE_THRESHOLD: 5 }));
vi.mock("@/lib/tax/taxProvider.server", () => ({ quoteTax: vi.fn() }));
import { getTradeDiscovery, getTradeBuilderData } from "./trades.functions";
import { listComingSoonProducts, getComingSoonProduct } from "./bazaarComingSoon.functions";
import { createConnectLoginLink, createConnectOnboardingLink, createConnectUpdateLink, adminCreateConnectLoginLink } from "./stripe-connect.functions";
import { setDefaultPaymentMethod } from "./buyerPayments.functions";
import { createOffer as createOfferExtracted } from "./createOffer.functions";
import { createOffer as createOfferLegacy, buyerAcceptCounter, buyerCounterBack } from "./offers.functions";

function client(rls: boolean) {
  return { from: (table: string) => {
    state.reads.push(table);
    let rows = [...(state.rows[table] ?? [])];
    if (rls && table === "vault_cards") rows = rows.filter((r) => r.user_id === "caller" || (r.visibility === "public" && r.owner_visible === true));
    if (rls && ["wishlist_items", "buyer_payment_methods"].includes(table)) rows = rows.filter((r) => r.user_id === "caller");
    const q: any = {
      select: () => q, eq: (k: string, v: unknown) => { rows = rows.filter((r) => r[k] === v); return q; },
      neq: (k: string, v: unknown) => { rows = rows.filter((r) => r[k] !== v); return q; },
      in: (k: string, v: unknown[]) => { rows = rows.filter((r) => v.includes(r[k])); return q; },
      or: () => q, order: () => q, limit: (n: number) => { rows = rows.slice(0, n); return q; },
      update: () => { state.writes.push(table); return q; }, insert: (data: any) => { state.writes.push(table); rows = [{ id: "new-fixture", ...data }]; return q; },
      single: async () => ({ data: rows[0] ?? null, error: state.failure ? {} : null }),
      maybeSingle: async () => ({ data: rows[0] ?? null, error: state.failure ? {} : null }),
      then: (resolve: any) => Promise.resolve({ data: rows, error: state.failure ? {} : null }).then(resolve),
    }; return q;
  }, rpc: async () => ({ data: true, error: null }) };
}
const run = (fn: unknown, data = {}) => (fn as any)({ data, context: { userId: "caller", supabase: client(true) } });
beforeEach(() => {
  vi.stubEnv("DEV", false); vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External calls forbidden."); }));
  state.adminReads = 0; state.reads = []; state.writes = []; state.failure = false;
  state.rows = { stripe_accounts: [{ seller_id: "caller", stripe_account_id: "acct_fixture" }], user_roles: [{ user_id: "caller", role: "admin" }] };
  state.provider = { accounts: { retrieve: vi.fn(async () => ({ id: "acct_fixture", metadata: { seller_id: "caller" } })), createLoginLink: vi.fn(async () => ({ url: "owner-link" })) }, accountLinks: { create: vi.fn(async () => ({ url: "owner-link" })) } };
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("actual Connect link handlers with fixture provider only", () => {
  const urls = { returnUrl: "https://pullbidlive.com/payouts?from=stripe", refreshUrl: "https://pullbidlive.com/payouts?from=stripe" };
  it.each([createConnectLoginLink, createConnectUpdateLink, createConnectOnboardingLink])("refuses caller-writable account mapping when provider ownership differs", async (fn) => {
    state.provider.accounts.retrieve.mockResolvedValue({ id: "acct_fixture", metadata: { seller_id: "other" } });
    await expect(run(fn, urls)).rejects.toThrow("Seller account ownership could not be verified.");
    expect(state.provider.accounts.createLoginLink).not.toHaveBeenCalled(); expect(state.provider.accountLinks.create).not.toHaveBeenCalled();
  });
  it.each([createConnectLoginLink, createConnectUpdateLink, createConnectOnboardingLink])("retains a verified owner's existing Connect workflow", async (fn) => {
    expect(await run(fn, urls)).toMatchObject({ url: "owner-link" });
    expect(state.provider.accounts.retrieve).toHaveBeenCalledOnce();
  });
  it("refuses provider failure without creating a link", async () => {
    state.provider.accounts.retrieve.mockRejectedValue(new Error("Unavailable"));
    await expect(run(createConnectLoginLink)).rejects.toThrow(); expect(state.provider.accounts.createLoginLink).not.toHaveBeenCalled();
  });
  it("denies a former administrator's support login", async () => {
    state.rows["user_roles"] = []; await expect(run(adminCreateConnectLoginLink, { sellerId: "caller" })).rejects.toThrow("Admin only");
    expect(state.provider.accounts.retrieve).not.toHaveBeenCalled();
  });
});

describe("provider-bound buyer customer and method ownership", () => {
  it("never adopts another customer's record based on a shared email", () => {
    expect(ownedCustomers([{ metadata: { userId: "other" } }, { metadata: {} }], "caller")).toEqual([]);
    expect(ownedCustomers([{ metadata: { userId: "caller" } }], "caller")).toHaveLength(1);
  });
  it("refuses missing, deleted and mismatched ownership", () => {
    const cases: { deleted?: boolean; metadata: Record<string, string> }[] = [{ metadata: {} }, { deleted: true, metadata: { user_id: "caller" } }, { metadata: { user_id: "other" } }];
    for (const c of cases) expect(() => assertBuyerCustomer(c, "caller")).toThrow();
    expect(() => assertBuyerCustomer({ metadata: { user_id: "caller" } }, "caller")).not.toThrow();
    expect(() => assertConnectOwner({ id: "other", metadata: { seller_id: "caller" } }, "acct_fixture", "caller")).toThrow();
  });
  it("verifies the saved method's actual attachment, not just a database owner column", async () => {
    const provider = { customers: { retrieve: vi.fn(async () => ({ metadata: { user_id: "caller" } })) }, paymentMethods: { retrieve: vi.fn(async () => ({ id: "pm_fixture", customer: "cus_other" })) } };
    await expect(verifyBuyerPayment(provider, "cus_fixture", "pm_fixture", "caller")).rejects.toThrow();
    provider.paymentMethods.retrieve.mockResolvedValue({ id: "pm_fixture", customer: "cus_fixture" });
    await expect(verifyBuyerPayment(provider, "cus_fixture", "pm_fixture", "caller")).resolves.toBeUndefined();
  });
  it("does not clear a valid default for another user's selected record", async () => {
    state.rows["buyer_payment_methods"] = [{ id: "other", user_id: "other" }];
    await expect(run(setDefaultPaymentMethod, { id: "other" })).rejects.toThrow("Payment method not found."); expect(state.writes).toEqual([]);
  });
  it("checks provider identity on a matching account too", async () => {
    await expect(verifyConnectOwner(state.provider, "acct_fixture", "caller")).resolves.toMatchObject({ id: "acct_fixture" });
  });
});

describe("actual discovery and builder respect caller RLS on both private paths", () => {
  function cards(visibility: string, ownerVisible = true) {
    state.rows["wishlist_items"] = [{ user_id: "caller", card_identity_id: "identity" }, { user_id: "other", card_identity_id: "my-identity" }];
    state.rows["vault_cards"] = [
      { id: "their-card", user_id: "other", name: "Card", visibility, owner_visible: ownerVisible, card_identity_id: "identity", is_sold: false, is_demo: false, collection_only: false, status: "active" },
      { id: "my-card", user_id: "caller", name: "My card", visibility: "private", card_identity_id: "my-identity", is_sold: false, is_demo: false, collection_only: false, status: "active" },
    ]; state.rows["profiles"] = [{ id: "other", username: "collector" }];
  }
  it.each([["private", true], ["public", false]])("hides private per-card or private owner collections", async (visibility, ownerVisible) => {
    cards(String(visibility), Boolean(ownerVisible)); expect(await run(getTradeDiscovery)).toEqual({ opportunities: [] }); expect(state.adminReads).toBe(0);
  });
  it("retains visible trade matches without exposing a private reverse wishlist", async () => {
    cards("public"); const result = await run(getTradeDiscovery);
    expect(result.opportunities).toHaveLength(1); expect(result.opportunities[0].theyHaveCount).toBe(1); expect(result.opportunities[0].iCanOfferCount).toBe(0); expect(result.opportunities[0].mutual).toBe(false);
    expect(state.adminReads).toBe(0);
  });
  it("builder refuses private counterpart cards even if per-card helper alone says yes", async () => {
    cards("public", false); const result = await run(getTradeBuilderData, { toUser: "other" }); expect(result.theirCards).toEqual([]); expect(result.myCards).toHaveLength(1);
  });
  it("fails closed on a database authorization failure", async () => {
    state.failure = true; await expect(run(getTradeDiscovery)).rejects.toThrow("Trade discovery is unavailable.");
  });
});

describe("public unpublished catalog endpoints", () => {
  it("returns no drafts for list or guessed detail IDs, without privileged queries", async () => {
    expect(await run(listComingSoonProducts)).toEqual([]); expect(await run(getComingSoonProduct, { id: "draft" })).toBeNull(); expect(state.adminReads).toBe(0); expect(state.reads).toEqual([]);
  });
});

describe("actual sibling offer payment paths", () => {
  function offerFixtures(owner = "caller") {
    state.rows["auction_queue"] = [{ id: "item", host_id: "seller", title: "Fixture", sold_to: null }];
    state.rows["buyer_payment_methods"] = [{ user_id: "caller", stripe_customer_id: "cus_fixture", stripe_payment_method_id: "pm_fixture" }];
    state.rows["queue_offers"] = [];
    state.provider.customers = { retrieve: vi.fn(async () => ({ metadata: { user_id: owner } })) };
    state.provider.paymentMethods = { retrieve: vi.fn(async () => ({ id: "pm_fixture", customer: "cus_fixture" })) };
    state.provider.paymentIntents = { create: vi.fn(async () => ({ id: "pi_fixture", status: "requires_capture" })), cancel: vi.fn() };
  }
  it.each([createOfferExtracted, createOfferLegacy])("denies a saved customer belonging to another user before authorization", async (fn) => {
    offerFixtures("other"); await expect(run(fn, { queueItemId: "item", amount: 10 })).rejects.toThrow("Payment method ownership could not be verified.");
    expect(state.provider.paymentIntents.create).not.toHaveBeenCalled();
  });
  it.each([createOfferExtracted, createOfferLegacy])("retains authorized offer creation for the saved card owner", async (fn) => {
    offerFixtures(); expect(await run(fn, { queueItemId: "item", amount: 10 })).toMatchObject({ ok: true });
    expect(state.provider.paymentIntents.create).toHaveBeenCalledOnce();
  });
  it.each([buyerAcceptCounter, buyerCounterBack])("denies a corrupted counter payment reference before cancelling or charging", async (fn) => {
    offerFixtures("other"); state.rows["queue_offers"] = [{ id: "offer", buyer_id: "caller", status: "countered", turn: "buyer", amount: 5, counter_amount: 15, stripe_customer_id: "cus_fixture", stripe_payment_method_id: "pm_fixture", payment_intent_id: "pi_fixture", auction_queue: { sold_to: null, host_id: "seller" } }];
    await expect(run(fn, { offerId: "offer", newAmount: 10 })).rejects.toThrow("Payment method ownership could not be verified.");
    expect(state.provider.paymentIntents.create).not.toHaveBeenCalled(); expect(state.provider.paymentIntents.cancel).not.toHaveBeenCalled();
  });
});
