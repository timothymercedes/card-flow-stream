import { describe, expect, it } from "vitest";
import { sellerReadinessMatchesViewer, sellerConnectReady, connectEnvForHost, connectSnapshot, connectTable, isStripeTestKey, saveConnectSnapshot } from "./connectStatus";

const enabled = { id: "acct_1", charges_enabled: true, payouts_enabled: true, details_submitted: true, capabilities: { transfers: "active", card_payments: "active" }, metadata: { seller_id: "seller-1" } };

describe("seller payout status", () => {
  it("is not started without an account", () => expect(connectSnapshot(null).status).toBe("not_started"));
  it("is incomplete until the seller submits their details", () =>
    expect(connectSnapshot({ id: "acct_1", details_submitted: false }).status).toBe("incomplete"));
  it("is pending while Stripe verifies submitted details", () =>
    expect(connectSnapshot({ id: "acct_1", details_submitted: true, requirements: { disabled_reason: "requirements.pending_verification" } }).status).toBe("pending"));
  it("is restricted when Stripe still needs information after submission", () =>
    expect(connectSnapshot({ id: "acct_1", details_submitted: true, charges_enabled: true, requirements: { past_due: ["individual.verification.document"], disabled_reason: "requirements.past_due" } }).status).toBe("restricted"));
  it("is restricted when Stripe rejected the account", () =>
    expect(connectSnapshot({ id: "acct_1", details_submitted: false, requirements: { disabled_reason: "rejected.fraud" } }).status).toBe("restricted"));
  it("is complete only when charges, bank payouts and transfers are all enabled", () => {
    expect(connectSnapshot(enabled).status).toBe("complete");
    expect(connectSnapshot({ ...enabled, capabilities: { transfers: "pending" } }).status).not.toBe("complete");
    expect(connectSnapshot({ ...enabled, capabilities: {} }).status).not.toBe("complete");
    expect(connectSnapshot({ ...enabled, payouts_enabled: false }).status).not.toBe("complete");
    expect(connectSnapshot({ ...enabled, charges_enabled: false }).status).not.toBe("complete");
    expect(connectSnapshot({ ...enabled, details_submitted: false }).status).not.toBe("complete");
  });
});

describe("test and live separation", () => {
  it("uses real accounts only on the published addresses", () => {
    for (const host of ["pullbidlive.com", "www.pullbidlive.com", "card-flow-stream.lovable.app", "PullBidLive.com"]) expect(connectEnvForHost(false, host)).toBe("live");
  });
  it("uses test mode on every preview, unknown or look-alike address", () => {
    for (const host of ["localhost", "", "id-preview--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app", "project--c81c8301-d89c-4830-8ab7-06f678968bc1-dev.lovable.app",
      "pullbidlive.com.evil.example", "evil-pullbidlive.com", "preview--card-flow-stream.lovable.app"]) expect(connectEnvForHost(false, host)).toBe("test");
  });
  it("uses test mode in development even on a published address", () => expect(connectEnvForHost(true, "pullbidlive.com")).toBe("test"));
  it("accepts only Stripe test keys for test mode", () => {
    expect(isStripeTestKey("sk_test_abc123")).toBe(true);
    expect(isStripeTestKey("rk_test_abc123")).toBe(true);
    for (const key of ["sk_live_abc123", "rk_live_abc123", "pk_test_abc123", "", undefined, null, "sk_test_", " sk_test_abc"]) expect(isStripeTestKey(key)).toBe(false);
  });
  it("keeps test and live accounts in different tables", () => {
    expect(connectTable("live")).toBe("stripe_accounts");
    expect(connectTable("test")).toBe("stripe_test_accounts");
  });
});

function fakeAdmin(rows: Record<string, { seller_id: string; stripe_account_id: string }[]>) {
  const writes: { table: string; patch: Record<string, unknown>; filters: Record<string, unknown> }[] = [];
  const reads: string[] = [];
  return { writes, reads, from: (table: string) => {
    const filters: Record<string, unknown> = {};
    let patch: Record<string, unknown> | null = null;
    const q: any = {
      select: () => { reads.push(table); return q; },
      update: (p: Record<string, unknown>) => { patch = p; return q; },
      eq: (k: string, v: unknown) => { filters[k] = v; return q; },
      maybeSingle: async () => ({ data: (rows[table] ?? []).find((r) => r.stripe_account_id === filters["stripe_account_id"]) ?? null, error: null }),
      then: (resolve: any) => { if (patch) writes.push({ table, patch, filters }); return Promise.resolve({ error: null }).then(resolve); },
    };
    return q;
  } };
}

describe("saving Stripe's account state", () => {
  it("a test account updates only the test table, never live accounts or profiles", async () => {
    const admin = fakeAdmin({ stripe_test_accounts: [{ seller_id: "seller-1", stripe_account_id: "acct_1" }] });
    const saved = await saveConnectSnapshot(admin, "test", enabled);
    expect(saved).toMatchObject({ sellerId: "seller-1", status: "complete", transfersActive: true });
    expect(admin.writes.map((w) => w.table)).toEqual(["stripe_test_accounts"]);
    expect(admin.reads).toEqual(["stripe_test_accounts"]);
    expect(admin.writes[0]?.patch).toMatchObject({ onboarding_status: "complete", transfers_active: true, charges_enabled: true, payouts_enabled: true, details_submitted: true });
  });
  it("a live account updates the live table and the seller's profile status together", async () => {
    const admin = fakeAdmin({ stripe_accounts: [{ seller_id: "seller-1", stripe_account_id: "acct_1" }] });
    await saveConnectSnapshot(admin, "live", { ...enabled, payouts_enabled: false, requirements: { disabled_reason: "requirements.pending_verification" } });
    expect(admin.writes.map((w) => w.table)).toEqual(["stripe_accounts", "profiles"]);
    expect(admin.writes[1]).toMatchObject({ patch: { stripe_onboarding_status: "pending" }, filters: { id: "seller-1" } });
    expect(admin.writes[0]?.patch).not.toHaveProperty("onboarding_status");
  });
  it("a test event for an account that only exists as a live account changes nothing", async () => {
    const admin = fakeAdmin({ stripe_accounts: [{ seller_id: "seller-1", stripe_account_id: "acct_1" }] });
    expect(await saveConnectSnapshot(admin, "test", enabled)).toBeNull();
    expect(admin.writes).toEqual([]);
  });
  it("an account tagged for a different seller is never synced", async () => {
    const admin = fakeAdmin({ stripe_test_accounts: [{ seller_id: "seller-2", stripe_account_id: "acct_1" }] });
    expect(await saveConnectSnapshot(admin, "test", enabled)).toBeNull();
    expect(admin.writes).toEqual([]);
  });
});

describe("seller screen readiness", () => {
  it("never reuses the previous seller's readiness on account change", () => {
    expect(sellerReadinessMatchesViewer({ userId: "seller-a" }, "seller-a")).toBe(true);
    expect(sellerReadinessMatchesViewer({ userId: "seller-a" }, "seller-b")).toBe(false);
    expect(sellerReadinessMatchesViewer(null, "seller-b")).toBe(false);
  });
  const ready = { environment: "test", charges_enabled: true, payouts_enabled: true, details_submitted: true, transfers_active: true };
  it("requires confirmed active transfers in sandbox, including after refresh", () => {
    expect(sellerConnectReady(ready)).toBe(true);
    expect(sellerConnectReady({ ...ready, transfers_active: false })).toBe(false);
    expect(sellerConnectReady({ environment: "test", charges_enabled: true, payouts_enabled: true, details_submitted: true })).toBe(false);
  });
  it("refuses incomplete payouts, identity or charges", () => {
    for (const key of ["charges_enabled", "payouts_enabled", "details_submitted"]) expect(sellerConnectReady({ ...ready, [key]: false })).toBe(false);
    expect(sellerConnectReady(null)).toBe(false);
  });
});
