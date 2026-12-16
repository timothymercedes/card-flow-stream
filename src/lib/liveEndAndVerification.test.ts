import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ roles: [] as string[], stream: null as any, staffCodeChecks: 0, adminUsed: 0, updates: [] as any[], finalize: [] as string[], provider: null as any, stripeAccounts: [] as any[], disableFails: false }));
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => { const b: any = { middleware: () => b, inputValidator: () => b, handler: (h: any) => h }; return b; } }));
vi.mock("@tanstack/react-start/server", () => ({ getRequest: () => new Request("https://pullbidlive.com/") }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("./staffCode.server", () => ({ assertStaffCodeUnlocked: async () => { state.staffCodeChecks++; throw new Error("Enter your staff authorization code to continue."); } }));
vi.mock("./liveSmartCheckout.server", () => ({ smartCheckoutOn: async () => false, settleShow: async () => {} }));
vi.mock("./securityAccount.server", () => ({ assertActiveBearer: vi.fn(), requestReadClient: vi.fn() }));
vi.mock("@/lib/paymentClients.server", () => ({ currentPaymentMode: () => "live", getStripe: () => state.provider, getTestStripe: () => state.provider }));
vi.mock("@/lib/stripe.server", () => ({ calculateFees: vi.fn(), calculateTipFees: vi.fn(), promotionDurationSeconds: vi.fn(), LIVE_BUYER_FEE_THRESHOLD: 5 }));
vi.mock("@/lib/tax/taxProvider.server", () => ({ quoteTax: vi.fn() }));
vi.mock("./payoutControl.server", () => ({ payoutControlEnforcedHere: async () => false }));
function db(admin: boolean) {
  return {
    from: (table: string) => {
      let rows: any[] = table === "user_roles" ? state.roles.map((role) => ({ role })) : table === "live_streams" ? (state.stream ? [state.stream] : []) : table === "live_stream_credentials" ? [{ cf_live_input_id: "a".repeat(32) }] : table === "stream_input_issuance" ? [{ user_id: state.stream?.seller_id }] : table === "stripe_accounts" ? state.stripeAccounts : [];
      const q: any = { select: () => q, eq: () => q, neq: () => q, maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        update: (patch: any) => { state.updates.push({ admin, patch }); rows = [{ id: state.stream.id }]; state.stream = { ...state.stream, ...patch }; return q; },
        insert: () => q, then: (resolve: any) => Promise.resolve({ data: rows, error: null }).then(resolve) };
      return q;
    },
    rpc: async (name: string) => { if (name === "finalize_auction_round" || name === "admin_replay_finalize") state.finalize.push(name); return { data: true, error: null }; },
    auth: { getUser: async () => ({ data: { user: { id: "host" } }, error: null }), admin: { getUserById: async () => ({ data: { user: { email: "host@example.invalid" } }, error: null }) } },
  };
}
vi.mock("@/integrations/supabase/client.server", () => ({ get supabaseAdmin() { state.adminUsed++; return db(true); } }));
import { endLiveSession } from "./liveTermination.functions";
import { startSellerVerification } from "./stripe-connect.functions";
import { validatePaymentReturnUrl } from "./checkoutReturnOrigin";
const end = (userId = "host", extra: Record<string, unknown> = {}) => (endLiveSession as any)({ data: { streamId: "11111111-1111-4111-8111-111111111111", ...extra }, context: { userId, supabase: db(false) } });
const live = (over: Record<string, unknown> = {}) => ({ id: "11111111-1111-4111-8111-111111111111", seller_id: "host", status: "live", mode: "auction", ends_at: null, ended_at: null, current_bidder_id: null, current_bid: null, winner_id: null, winning_bid: null, ...over });

beforeEach(() => {
  vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "b".repeat(32)); vi.stubEnv("CLOUDFLARE_STREAM_API_TOKEN", "token");
  state.roles = []; state.stream = live(); state.staffCodeChecks = 0; state.adminUsed = 0; state.updates = []; state.finalize = []; state.disableFails = false; state.stripeAccounts = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (state.disableFails) return new Response("{}", { status: 500 });
    return new Response(JSON.stringify(init?.method === "PUT" ? { success: true, result: { enabled: false } } : { success: true, result: { meta: { pullbid_user_id: "host" } } }), { status: 200 });
  }));
});

describe("End Live", () => {
  it("lets the Owner end their own show as a seller, with no staff code", async () => {
    state.roles = ["owner"];
    await expect(end()).resolves.toMatchObject({ ended: true, alreadyEnded: false, broadcastStopped: true });
    expect(state.staffCodeChecks).toBe(0);
    expect(state.updates).toHaveLength(1);
    expect(state.updates[0]).toMatchObject({ admin: false, patch: { status: "ended", is_active: false } });
  });
  it("still asks staff for their code before ending another member's show", async () => {
    state.roles = ["admin"];
    await expect(end("someone-on-staff", { reason: "Reported content" })).rejects.toThrow("staff authorization code");
    expect(state.updates).toHaveLength(0);
  });
  it("closes the show even when the video service cannot confirm the shutdown", async () => {
    state.disableFails = true;
    await expect(end()).resolves.toMatchObject({ ended: true, broadcastStopped: false });
    expect(state.stream.status).toBe("ended");
  });
  it("is safe to repeat: a second End Live changes nothing and settles nothing again", async () => {
    await end();
    const before = state.updates.length;
    await expect(end()).resolves.toMatchObject({ ended: true, alreadyEnded: true });
    expect(state.updates).toHaveLength(before);
    expect(state.finalize).toHaveLength(0);
  });
  it("waits for the timer while a bidder holds the round instead of dropping the bid", async () => {
    state.stream = live({ ends_at: new Date(Date.now() + 20_000).toISOString(), current_bidder_id: "buyer", current_bid: 12 });
    const result = await end();
    expect(result.ended).toBe(false);
    expect(result.waitSeconds).toBeGreaterThan(0);
    expect(state.updates).toHaveLength(0);
  });
  it("records the winner of an expired round before closing", async () => {
    state.stream = live({ ends_at: new Date(Date.now() - 1000).toISOString(), current_bidder_id: "buyer", current_bid: 12 });
    await expect(end()).resolves.toMatchObject({ ended: true });
    expect(state.finalize).toEqual(["finalize_auction_round"]);
  });
  it("refuses a member who is neither the host nor staff", async () => {
    await expect(end("stranger")).rejects.toThrow("permission denied");
  });
});

describe("Seller verification", () => {
  it("returns sellers to every page that shows the verification step", () => {
    for (const path of ["/sell", "/sell/bulk", "/listings/new", "/store", "/payouts", "/seller/shipping"])
      expect(validatePaymentReturnUrl(`https://pullbidlive.com${path}?connect=return`, "https://pullbidlive.com", false)).toBe(`https://pullbidlive.com${path}?connect=return`);
    for (const bad of ["https://pullbidlive.com/admin?connect=return", "https://evil.example/sell?connect=return", "https://pullbidlive.com/sell?next=https://evil.example"])
      expect(() => validatePaymentReturnUrl(bad, "https://pullbidlive.com", false)).toThrow("Invalid payment return address.");
  });
  const start = (returnUrl: string) => (startSellerVerification as any)({ data: { returnUrl, refreshUrl: returnUrl }, context: { userId: "host", supabase: { ...db(false), rpc: async () => ({ data: true, error: null }) } } });
  it("opens Stripe for a seller who has not finished, reusing their existing account", async () => {
    state.stripeAccounts = [{ seller_id: "host", stripe_account_id: "acct_1" }];
    state.provider = { accounts: { retrieve: async () => ({ id: "acct_1", metadata: { seller_id: "host" } }), create: vi.fn() }, accountLinks: { create: async () => ({ url: "https://connect.stripe.com/setup/x" }) } };
    await expect(start("https://pullbidlive.com/listings/new?connect=return")).resolves.toEqual({ ok: true, url: "https://connect.stripe.com/setup/x", environment: "live" });
    expect(state.provider.accounts.create).not.toHaveBeenCalled();
  });
  it("names the reason instead of a generic retry, without weakening any check", async () => {
    await expect(start("https://pullbidlive.com/admin?connect=return")).resolves.toEqual({ ok: false, code: "return_page" });
    state.stripeAccounts = [{ seller_id: "host", stripe_account_id: "acct_1" }];
    state.provider = { accounts: { retrieve: async () => ({ id: "acct_1", metadata: { seller_id: "someone-else" } }) }, accountLinks: { create: vi.fn() } };
    await expect(start("https://pullbidlive.com/sell?connect=return")).resolves.toEqual({ ok: false, code: "account_mismatch" });
    expect(state.provider.accountLinks.create).not.toHaveBeenCalled();
    state.provider = { accounts: { retrieve: async () => { throw Object.assign(new Error("secret provider text"), { type: "StripeInvalidRequestError" }); } }, accountLinks: { create: vi.fn() } };
    await expect(start("https://pullbidlive.com/sell?connect=return")).resolves.toEqual({ ok: false, code: "stripe_setup" });
    state.provider = { accounts: { retrieve: async () => { throw new Error("socket hang up"); } }, accountLinks: { create: vi.fn() } };
    await expect(start("https://pullbidlive.com/sell?connect=return")).resolves.toEqual({ ok: false, code: "stripe_unavailable" });
  });
});
