import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertBuyerCustomer, assertConnectOwner, ownedCustomers, verifyBuyerPayment, verifyConnectOwner, assertCurrentPaymentActor, resolveOwnedCustomer, verifyOfferIntent } from "./stripeOwnership";
const state = vi.hoisted(() => ({ rows: {} as Record<string, any[]>, provider: null as any, adminReads: 0, reads: [] as string[], writes: [] as string[], failure: false, active: true, identity: "caller", url: "https://pullbidlive.com/", testProvider: null as any }));
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => { const b: any = { middleware: () => b, inputValidator: () => b, handler: (h: any) => h }; return b; } }));
vi.mock("@tanstack/react-start/server", () => ({ getRequest: () => new Request(state.url) }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("./securityAccount.server", () => ({ assertActiveBearer: vi.fn(), requestReadClient: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ get supabaseAdmin() { state.adminReads++; return Object.assign(client(false), { auth: { admin: { getUserById: async () => ({ data: { user: { factors: [{ factor_type: "totp", status: "verified", created_at: "2026-01-01T00:00:00Z" }] } }, error: null }) } } }); } }));
vi.mock("./collection.functions", () => ({ computeCollectionBooks: async () => [] }));
vi.mock("@/lib/paymentClients.server", async () => { const pm = await import("./paymentMode"); return ({ currentPaymentMode: () => pm.paymentModeFor(import.meta.env.DEV === true, new URL(state.url).hostname), getStripe: () => state.provider, getTestStripe: () => { if (!state.testProvider) throw new Error("Stripe test mode is not set up yet"); return state.testProvider; } }); });
vi.mock("@/lib/stripe.server", () => ({ calculateFees: vi.fn(), calculateTipFees: vi.fn(), promotionDurationSeconds: vi.fn() }));
vi.mock("@/lib/tax/taxProvider.server", () => ({ quoteTax: vi.fn() }));
// The complete-price quote has its own journey (scripts/journeys/live_offers.py); here it is a fixed answer so the ownership checks are what is tested.
vi.mock("@/lib/liveOfferPayment.server", () => ({ quoteOfferForBuyer: async () => ({ totalCents: 1000, sellerProcessingFeeCents: 0 }), liveQuoteMetadata: () => ({}), orderFieldsFromQuoteMetadata: () => null, offerSellerRouting: async () => ({ transfer_data: { destination: "acct_fixture" } }), offerApplicationFeeCents: () => 180 }));
import { getTradeDiscovery, getTradeBuilderData, createTrade, respondToTrade } from "./trades.functions";
import { existsSync, readFileSync } from "node:fs";
import { createConnectLoginLink, createConnectOnboardingLink, createConnectUpdateLink, adminCreateConnectLoginLink } from "./stripe-connect.functions";
import { setDefaultPaymentMethod, removePaymentMethod } from "./buyerPayments.functions";
import { createOffer as createOfferExtracted } from "./createOffer.functions";
import { createOffer as createOfferLegacy, buyerAcceptCounter, buyerCounterBack, cancelOffer, acceptOffer, declineOffer, buyerDeclineCounter, expireOffersInternal } from "./offers.functions";

function client(rls: boolean) {
  return { from: (table: string) => {
    state.reads.push(table);
    let rows = [...(state.rows[table] ?? [])];
    if (rls && table === "vault_cards") rows = rows.filter((r) => r.user_id === "caller" || (r.visibility === "public" && r.owner_visible === true));
    if (rls && ["wishlist_items", "buyer_payment_methods"].includes(table)) rows = rows.filter((r) => r.user_id === "caller");
    const q: any = {
      select: () => q, eq: (k: string, v: unknown) => { rows = rows.filter((r) => r[k] === v); return q; },
      neq: (k: string, v: unknown) => { rows = rows.filter((r) => r[k] !== v); return q; },
      lt: (k: string, v: string) => { rows = rows.filter((r) => typeof r[k] === "string" && r[k] < v); return q; },
      in: (k: string, v: unknown[]) => { rows = rows.filter((r) => v.includes(r[k])); return q; },
      or: () => q, order: () => q, limit: (n: number) => { rows = rows.slice(0, n); return q; },
      update: () => { state.writes.push(table); return q; }, delete: () => { state.writes.push(table); return q; }, insert: (data: any) => { state.writes.push(table); rows = [{ id: "new-fixture", ...data }]; return q; },
      single: async () => ({ data: rows[0] ?? null, error: state.failure ? {} : null }),
      maybeSingle: async () => ({ data: rows[0] ?? null, error: state.failure ? {} : null }),
      then: (resolve: any) => Promise.resolve({ data: rows, error: state.failure ? {} : null }).then(resolve),
    }; return q;
  }, auth: { getUser: async () => ({ data: { user: { id: state.identity } }, error: null }), admin: { getUserById: async () => ({ data: { user: { email: "fixture@example.invalid" } }, error: null }) } },
    // my_vault_cards is not installed in the live database yet, so the owner read falls back to the member's own rows.
    rpc: (name: string): any => { if (name !== "my_vault_cards") return rpcResult(name); const absent: any = Promise.resolve({ data: null, error: { code: "PGRST202" } }); for (const m of ["select", "eq", "neq", "limit", "order"]) absent[m] = () => absent; return absent; } };
  async function rpcResult(name: string) { return ({ data: name === "security_actor_active" ? state.active : name === "security_current_staff" ? (state.rows["user_roles"] ?? []).some((r) => r.user_id === "caller" && ["admin", "owner"].includes(r.role)) : true, error: null }); }
}
const run = (fn: unknown, data = {}) => (fn as any)({ data, context: { userId: "caller", supabase: client(true), claims: { sub: "caller", aal: "aal2", amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) - 60 }, { method: "totp", timestamp: Math.floor(Date.now() / 1000) }] } } });
beforeEach(() => {
  vi.stubEnv("DEV", false); vi.stubEnv("LIVE_SELLER_SALES_RELEASED", "true"); vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External calls forbidden."); }));
  state.url = "https://pullbidlive.com/"; state.testProvider = null; state.adminReads = 0; state.reads = []; state.writes = []; state.failure = false; state.active = true; state.identity = "caller";
  state.rows = { stripe_accounts: [{ seller_id: "caller", stripe_account_id: "acct_fixture" }], user_roles: [{ user_id: "caller", role: "admin" }] };
  state.provider = { accounts: { retrieve: vi.fn(async () => ({ id: "acct_fixture", metadata: { seller_id: "caller" } })), createLoginLink: vi.fn(async () => ({ url: "owner-link" })) }, accountLinks: { create: vi.fn(async () => ({ url: "owner-link" })) } };
});

describe("customer adoption and stored-intent operation boundaries", () => {
  it("does not adopt or relabel a Customer sharing the caller's email", async () => {
    const provider = { customers: { search: vi.fn(async () => ({ data: [{ id: "foreign", created: 1, metadata: { userId: "other" } }] })),
      create: vi.fn(async () => ({ id: "new-owned" })), list: vi.fn(), update: vi.fn() } };
    expect(await resolveOwnedCustomer(provider, "caller", "fixture@example.invalid", "sandbox")).toBe("new-owned");
    expect(provider.customers.list).not.toHaveBeenCalled(); expect(provider.customers.update).not.toHaveBeenCalled();
    expect(provider.customers.create).toHaveBeenCalledWith(expect.objectContaining({ metadata: { userId: "caller" } }), expect.objectContaining({ idempotencyKey: "customer:sandbox:caller" }));
  });
  it("reuses only an owned Customer and rejects query-injection identities", async () => {
    const provider = { customers: { search: vi.fn(async () => ({ data: [{ id: "owned", created: 1, metadata: { userId: "caller" } }] })), create: vi.fn() } };
    expect(await resolveOwnedCustomer(provider, "caller", null, "sandbox")).toBe("owned"); expect(provider.customers.create).not.toHaveBeenCalled();
    await expect(resolveOwnedCustomer(provider, "caller' OR true", null, "sandbox")).rejects.toThrow();
    expect(provider.customers.search).toHaveBeenCalledOnce();
  });
  function intentFixture() {
    const offer = { id: "offer", buyer_id: "caller", queue_item_id: "item", amount: 10, status: "pending", turn: "buyer", expires_at: "2026-01-01", payment_status: "authorized", payment_intent_id: "pi_fixture", stripe_customer_id: "cus_fixture", stripe_payment_method_id: "pm_fixture", auction_queue: { host_id: "seller", sold_to: null } };
    const intent = { id: "pi_fixture", amount: 1000, currency: "usd", customer: "cus_fixture", payment_method: "pm_fixture", metadata: { kind: "queue_offer", buyer_id: "caller", seller_id: "seller", queue_item_id: "item" } };
    state.rows["queue_offers"] = [offer];
    state.provider.paymentIntents = { retrieve: vi.fn(async () => intent), cancel: vi.fn(async () => ({})), capture: vi.fn() };
    return { offer, intent };
  }
  it.each(["buyer", "seller", "item", "customer", "method", "amount"])("refuses mismatched %s before any intent mutation", async (field) => {
    const { offer, intent } = intentFixture();
    if (field === "buyer") intent.metadata.buyer_id = "other";
    if (field === "seller") intent.metadata.seller_id = "other";
    if (field === "item") intent.metadata.queue_item_id = "other";
    if (field === "customer") intent.customer = "other";
    if (field === "method") intent.payment_method = "other";
    if (field === "amount") intent.amount = 1;
    await expect(verifyOfferIntent(state.provider, offer, "seller")).rejects.toThrow("Offer payment ownership could not be verified.");
    expect(state.provider.paymentIntents.cancel).not.toHaveBeenCalled(); expect(state.provider.paymentIntents.capture).not.toHaveBeenCalled();
  });
  it("preserves verified buyer cancellation without a caller-client financial write", async () => {
    const { offer } = intentFixture(); offer.expires_at = "2099-01-01"; expect(await run(cancelOffer, { offerId: "offer" })).toEqual({ ok: true });
    expect(state.provider.paymentIntents.cancel).toHaveBeenCalledOnce();
  });
  it.each([cancelOffer, buyerDeclineCounter])("denies a poisoned stored payment in buyer cancellation paths", async (fn) => {
    const { offer, intent } = intentFixture(); offer.status = "countered"; offer.expires_at = "2099-01-01"; intent.metadata.buyer_id = "other";
    await expect(run(fn, { offerId: "offer" })).rejects.toThrow("Offer payment ownership could not be verified.");
    expect(state.provider.paymentIntents.cancel).not.toHaveBeenCalled(); expect(state.writes).toEqual([]);
  });
  it.each([acceptOffer, declineOffer])("denies seller mutation of a foreign payment before capture/cancel", async (fn) => {
    const { offer, intent } = intentFixture(); offer.auction_queue.host_id = "caller"; offer.expires_at = "2099-01-01"; intent.metadata.seller_id = "other";
    await expect(run(fn, { offerId: "offer" })).rejects.toThrow("Offer payment ownership could not be verified.");
    expect(state.provider.paymentIntents.cancel).not.toHaveBeenCalled(); expect(state.provider.paymentIntents.capture).not.toHaveBeenCalled(); expect(state.writes).toEqual([]);
  });
  it("expiry job preserves an unverifiable row without provider mutations", async () => {
    const { intent } = intentFixture(); intent.metadata.buyer_id = "other";
    expect(await expireOffersInternal()).toEqual({ expired: 0 });
    expect(state.provider.paymentIntents.retrieve).toHaveBeenCalledOnce();
    expect(state.provider.paymentIntents.cancel).not.toHaveBeenCalled(); expect(state.writes).toEqual([]);
  });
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
  it("refuses payout-detail changes without two-step verification", async () => {
    await expect((createConnectUpdateLink as any)({ data: urls, context: { userId: "caller", supabase: client(true), claims: { sub: "caller", aal: "aal1" } } })).rejects.toThrow("Two-step verification");
    expect(state.provider.accounts.retrieve).not.toHaveBeenCalled();
  });

  describe("previews use Stripe test mode only", () => {
    const previewUrls = { returnUrl: "https://id-preview--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app/payouts?from=stripe", refreshUrl: "https://id-preview--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app/payouts" };
    const testProvider = () => ({ accounts: { retrieve: vi.fn(async (id: string) => ({ id, metadata: { seller_id: "caller" } })), create: vi.fn(async () => ({ id: "acct_testnew" })), createLoginLink: vi.fn(async () => ({ url: "test-login" })) }, accountLinks: { create: vi.fn(async () => ({ url: "test-link" })) } });
    beforeEach(() => { state.url = "https://id-preview--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app/_serverFn/x"; });
    it.each([createConnectLoginLink, createConnectUpdateLink, createConnectOnboardingLink])("never falls back to the live key when the test key is missing", async (fn) => {
      await expect(run(fn, previewUrls)).rejects.toThrow("Stripe test mode is not set up yet");
      expect(state.provider.accounts.retrieve).not.toHaveBeenCalled(); expect(state.provider.accountLinks.create).not.toHaveBeenCalled();
      expect(state.writes).toEqual([]);
    });
    it("creates one test account for a new seller and saves it only in the test table", async () => {
      state.testProvider = testProvider();
      // The seller already has a real account; a preview must neither read nor reuse it.
      expect(await run(createConnectOnboardingLink, previewUrls)).toMatchObject({ url: "test-link", stripeAccountId: "acct_testnew", environment: "test" });
      expect(state.testProvider.accounts.create).toHaveBeenCalledWith(expect.objectContaining({ type: "express", metadata: { seller_id: "caller" }, capabilities: { card_payments: { requested: true }, transfers: { requested: true } } }), { idempotencyKey: expect.stringMatching(/^connect-account:test:caller(:on-request)?$/) });
      expect(state.writes).toEqual(["stripe_test_accounts"]); expect(state.reads).not.toContain("stripe_accounts");
      expect(state.provider.accounts.retrieve).not.toHaveBeenCalled();
      expect(state.testProvider.accountLinks.create).toHaveBeenCalledWith(expect.objectContaining({ account: "acct_testnew", type: "account_onboarding", return_url: previewUrls.returnUrl }));
    });
    it("resumes the existing test account instead of creating another", async () => {
      state.testProvider = testProvider(); state.rows["stripe_test_accounts"] = [{ seller_id: "caller", stripe_account_id: "acct_testexisting" }];
      expect(await run(createConnectOnboardingLink, previewUrls)).toMatchObject({ stripeAccountId: "acct_testexisting" });
      expect(state.testProvider.accounts.create).not.toHaveBeenCalled(); expect(state.writes).toEqual([]);
    });
    it("refuses a test account that Stripe says belongs to another seller", async () => {
      state.testProvider = testProvider(); state.rows["stripe_test_accounts"] = [{ seller_id: "caller", stripe_account_id: "acct_testexisting" }];
      state.testProvider.accounts.retrieve.mockResolvedValue({ id: "acct_testexisting", metadata: { seller_id: "other" } });
      await expect(run(createConnectOnboardingLink, previewUrls)).rejects.toThrow("Seller account ownership could not be verified.");
      expect(state.testProvider.accountLinks.create).not.toHaveBeenCalled();
    });
    it("another seller's test account is never returned to the caller", async () => {
      state.testProvider = testProvider(); state.rows["stripe_test_accounts"] = [{ seller_id: "other", stripe_account_id: "acct_testother" }];
      expect(await run(createConnectOnboardingLink, previewUrls)).toMatchObject({ stripeAccountId: "acct_testnew" });
      expect(state.testProvider.accountLinks.create).not.toHaveBeenCalledWith(expect.objectContaining({ account: "acct_testother" }));
    });
    it("staff login links to real seller dashboards stay unavailable", async () => {
      state.testProvider = testProvider();
      await expect(run(adminCreateConnectLoginLink, { sellerId: "caller" })).rejects.toThrow("disabled in preview");
      expect(state.provider.accounts.retrieve).not.toHaveBeenCalled();
    });
  });
  it("the published site keeps using the real account and refuses preview return addresses", async () => {
    await expect(run(createConnectOnboardingLink, { returnUrl: "https://id-preview--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app/payouts?from=stripe", refreshUrl: "https://pullbidlive.com/payouts" })).rejects.toThrow("Invalid payment return address.");
    expect(await run(createConnectOnboardingLink, urls)).toMatchObject({ environment: "live", stripeAccountId: "acct_fixture" });
    expect(state.reads).not.toContain("stripe_test_accounts");
  });

  it.each([createConnectLoginLink, createConnectUpdateLink, createConnectOnboardingLink])("denies suspended actors before any provider lookup", async (fn) => {
    state.active = false;
    await expect(run(fn, urls)).rejects.toThrow("Payment access unavailable.");
    expect(state.provider.accounts.retrieve).not.toHaveBeenCalled();
  });
  it("denies forged authenticated identity", async () => {
    state.identity = "other";
    await expect(run(createConnectLoginLink)).rejects.toThrow("Payment access unavailable.");
    expect(state.provider.accounts.createLoginLink).not.toHaveBeenCalled();
  });
  it("staff can no longer open a seller's bank and payout settings, even as an administrator", async () => {
    await expect(run(adminCreateConnectLoginLink, { sellerId: "caller" })).rejects.toThrow("Staff cannot open a seller's bank and payout settings");
    expect(state.provider.accounts.retrieve).not.toHaveBeenCalled();
    expect(state.provider.accounts.createLoginLink).not.toHaveBeenCalled();
  });
  it("an authenticator code from earlier in the sign-in does not open bank settings", async () => {
    const stale = { userId: "caller", supabase: client(true), claims: { sub: "caller", aal: "aal2", amr: [{ method: "totp", timestamp: Math.floor(Date.now() / 1000) - 3600 }] } };
    await expect((createConnectLoginLink as any)({ data: {}, context: stale })).rejects.toThrow("Two-step verification");
    await expect((createConnectUpdateLink as any)({ data: urls, context: stale })).rejects.toThrow("Two-step verification");
    expect(state.provider.accounts.createLoginLink).not.toHaveBeenCalled(); expect(state.provider.accountLinks.create).not.toHaveBeenCalled();
  });
  it("suspension during provider lookup prevents issuing an owner link", async () => {
    state.provider.accounts.retrieve.mockImplementation(async () => { state.active = false; return { id: "acct_fixture", metadata: { seller_id: "caller" } }; });
    await expect(run(createConnectLoginLink)).rejects.toThrow("Payment access unavailable.");
    expect(state.provider.accounts.createLoginLink).not.toHaveBeenCalled();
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
  it("removes an already-detached owner method locally without mutating the provider", async () => {
    state.rows["buyer_payment_methods"] = [{ id: "saved", user_id: "caller", stripe_customer_id: "cus_fixture", stripe_payment_method_id: "pm_fixture", is_default: false }];
    state.provider.customers = { retrieve: vi.fn(async () => ({ metadata: { user_id: "caller" } })) };
    state.provider.paymentMethods = { retrieve: vi.fn(async () => ({ id: "pm_fixture", customer: null })), detach: vi.fn() };
    expect(await run(removePaymentMethod, { id: "saved" })).toEqual({ ok: true });
    expect(state.provider.paymentMethods.detach).not.toHaveBeenCalled(); expect(state.writes).toEqual(["buyer_payment_methods"]);
  });
  it("denies a foreign detached mapping without provider or local mutations", async () => {
    state.rows["buyer_payment_methods"] = [{ id: "saved", user_id: "caller", stripe_customer_id: "cus_fixture", stripe_payment_method_id: "pm_fixture" }];
    state.provider.customers = { retrieve: vi.fn(async () => ({ metadata: { user_id: "other" } })) };
    state.provider.paymentMethods = { retrieve: vi.fn(), detach: vi.fn() };
    await expect(run(removePaymentMethod, { id: "saved" })).rejects.toThrow();
    expect(state.provider.paymentMethods.detach).not.toHaveBeenCalled(); expect(state.writes).toEqual([]);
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
  it("create refuses selected private counterpart cards and cross-user offered cards", async () => {
    cards("private");
    await expect(run(createTrade, { toUser: "other", fromCardIds: ["my-card"], toCardIds: ["their-card"], cashAmount: 0 })).rejects.toThrow("Card unavailable for this trade");
    cards("public");
    await expect(run(createTrade, { toUser: "other", fromCardIds: ["their-card"], toCardIds: [], cashAmount: 0 })).rejects.toThrow("Card unavailable for this trade");
    expect(state.writes).toEqual([]);
  });
  it("create preserves visible two-sided trades with caller-derived ownership", async () => {
    cards("public");
    expect(await run(createTrade, { toUser: "other", fromCardIds: ["my-card"], toCardIds: ["their-card"], cashAmount: 0 })).toEqual({ id: true });
    expect(state.adminReads).toBe(0);
  });
  it("counter refuses unrelated parent ownership and hidden counterpart selections", async () => {
    cards("public"); state.rows["trades"] = [{ id: "parent", from_user: "other", to_user: "unrelated", status: "pending" }];
    await expect(run(respondToTrade, { action: "counter", tradeId: "parent" })).rejects.toThrow("Trade not found");
    cards("private"); state.rows["trades"] = [{ id: "parent", from_user: "other", to_user: "caller", status: "pending" }];
    await expect(run(respondToTrade, { action: "counter", tradeId: "parent", toCardIds: ["their-card"], fromCardIds: ["my-card"] })).rejects.toThrow("Card unavailable for this trade");
    expect(state.writes).toEqual([]);
  });
});

describe("public unpublished catalog endpoints", () => {
  it("has no public draft-teaser handler and shopping reads only published rows in active stores", () => {
    expect(existsSync("src/lib/bazaarComingSoon.functions.ts")).toBe(false);
    const shopping = readFileSync("src/lib/bazaarShopping.functions.ts", "utf8");
    expect(shopping).toContain('.eq("status", "published").eq("bazaar_stores.status", "active")');
    for (const route of ["src/routes/bazaar.index.tsx", "src/routes/bazaar.products.$id.tsx"]) expect(readFileSync(route, "utf8")).not.toMatch(/ComingSoon/);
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
    // The hold is routed to the seller like an auction win, with PullBid Live's share set on the payment itself.
    expect(state.provider.paymentIntents.create.mock.calls[0]![0]).toMatchObject({ transfer_data: { destination: "acct_fixture" }, application_fee_amount: 180, capture_method: "manual" });
  });
  it.each([buyerAcceptCounter, buyerCounterBack])("denies a corrupted counter payment reference before cancelling or charging", async (fn) => {
    offerFixtures("other"); state.rows["queue_offers"] = [{ id: "offer", buyer_id: "caller", status: "countered", turn: "buyer", amount: 5, counter_amount: 15, stripe_customer_id: "cus_fixture", stripe_payment_method_id: "pm_fixture", payment_intent_id: "pi_fixture", auction_queue: { sold_to: null, host_id: "seller" } }];
    await expect(run(fn, { offerId: "offer", newAmount: 10 })).rejects.toThrow("Payment method ownership could not be verified.");
    expect(state.provider.paymentIntents.create).not.toHaveBeenCalled(); expect(state.provider.paymentIntents.cancel).not.toHaveBeenCalled();
  });
});
