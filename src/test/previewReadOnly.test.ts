import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { isReadAction, isReadRpc, previewIsViewOnly, previewWriteProblem, PREVIEW_READ_ONLY_MESSAGE } from "@/lib/previewReadOnly";
import { authenticatorSetUpSafely, primarySignInAt, signedInRecently } from "@/lib/twoStepFresh";
import { payoutDestinationRef } from "@/lib/payoutControl";

const LIVE_DB = "https://yklpitgmqyclscnsswte.supabase.co";
describe("preview is view-only on the live records", () => {
  it("applies only to previews and local runs on the live database, never to the published site or a separate test copy", () => {
    expect(previewIsViewOnly(false, "pullbidlive.com", LIVE_DB)).toBe(false);
    expect(previewIsViewOnly(false, "www.pullbidlive.com", LIVE_DB)).toBe(false);
    expect(previewIsViewOnly(false, "card-flow-stream.lovable.app", LIVE_DB)).toBe(false);
    expect(previewIsViewOnly(false, null, LIVE_DB)).toBe(false); // unknown address never stops the live site's own work
    expect(previewIsViewOnly(false, "id-preview--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app", LIVE_DB)).toBe(true);
    expect(previewIsViewOnly(true, "localhost", LIVE_DB)).toBe(true);
    expect(previewIsViewOnly(true, "localhost", "https://someothertestcopy.supabase.co")).toBe(false);
  });
  it("runs reads and sign-in, and refuses every action that changes something or is not recognised", () => {
    for (const read of ["getShippingReserveFn", "listMyOrders", "adminListAuditLogs", "sellerGetSummary", "searchUsersFn", "checkUsername", "signInWithIdentifier", "getMyPayoutDestination"]) expect(isReadAction(read), read).toBe(true);
    for (const change of ["requestPayout", "createMarketplaceCheckout", "refundOrderAction", "saveStoreDesign", "buyEnvelopePostageFn", "notifyDirectMessageFn", "recordSessionSignalFn", "setFounderEnrollmentFn", "ownerResetMemberTwoStep", "createConnectLoginLink", "resolveSecurityAlertsFn", "getOrCreateCart", "checkoutCart", "somethingNew", "", null]) expect(isReadAction(change), String(change)).toBe(false);
  });
  it("classifies every server action in the app, so none is left out by accident", () => {
    const files: string[] = [];
    const walk = (dir: string) => { for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (/\.functions\.tsx?$/.test(f)) files.push(p); } };
    walk("src");
    const names = files.flatMap((f) => [...readFileSync(f, "utf8").matchAll(/export const (\w+) = createServerFn/g)].map((m) => m[1]!));
    expect(names.length).toBeGreaterThan(500);
    // Money, postage and messages can never be classified as reads.
    for (const n of names) if (/^(request|refund|buy|charge|create|notify|send|withdraw|save|set|delete|remove|publish|decide|record)/.test(n)) expect(isReadAction(n), n).toBe(false);
  });
  it("refuses browser changes sent straight to the database, but allows reads and signing in", () => {
    const p = (path: string, method: string) => previewWriteProblem(`${LIVE_DB}${path}`, method, LIVE_DB);
    expect(p("/rest/v1/orders?select=*", "GET")).toBeNull();
    expect(p("/auth/v1/token?grant_type=password", "POST")).toBeNull();
    expect(p("/rest/v1/rpc/search_marketplace", "POST")).toBeNull();
    expect(p("/storage/v1/object/sign/media/a.jpg", "POST")).toBeNull();
    expect(previewWriteProblem("https://api.stripe.com/v1/tokens", "POST", LIVE_DB)).toBeNull();
    for (const [path, method] of [["/rest/v1/orders", "POST"], ["/rest/v1/profiles?id=eq.1", "PATCH"], ["/rest/v1/cart_items?id=eq.1", "DELETE"], ["/rest/v1/rpc/place_live_bid", "POST"], ["/rest/v1/rpc/staff_release_payout_lock", "POST"], ["/storage/v1/object/media/a.jpg", "POST"], ["/auth/v1/signup", "POST"]] as const) expect(p(path, method), path).toBe(PREVIEW_READ_ONLY_MESSAGE);
    expect(isReadRpc("private_call_start")).toBe(false);
  });
  it("is the last gate on every server action", () => {
    const start = readFileSync("src/start.ts", "utf8");
    expect(start).toMatch(/functionMiddleware: \[attachSupabaseAuth, enforceActiveAccount, refusePreviewChanges\]/);
  });
});

describe("authenticator set-up for payout changes", () => {
  const claims = (amr: Array<{ method: string; timestamp: number }>) => ({ aal: "aal2", amr });
  it("reads the real sign-in time, ignoring authenticator codes and session refreshes", () => {
    expect(primarySignInAt(claims([{ method: "totp", timestamp: 900 }, { method: "token_refresh", timestamp: 950 }, { method: "password", timestamp: 100 }]))).toBe(100);
    expect(primarySignInAt(null)).toBe(0);
  });
  it("trusts an authenticator that existed before the sign-in or was set up right after it, and nothing else", () => {
    const c = claims([{ method: "password", timestamp: 10_000 }, { method: "totp", timestamp: 10_100 }]);
    expect(authenticatorSetUpSafely(c, 5_000)).toBe(true);          // set up long ago
    expect(authenticatorSetUpSafely(c, 10_000 + 14 * 60)).toBe(true); // right after signing in
    expect(authenticatorSetUpSafely(c, 10_000 + 16 * 60)).toBe(false); // added later in an open session
    expect(authenticatorSetUpSafely(claims([{ method: "totp", timestamp: 10_100 }]), 5_000)).toBe(false); // sign-in unknown
    expect(signedInRecently(c, 10_000 + 60)).toBe(true);
    expect(signedInRecently(c, 10_000 + 3600)).toBe(false);
  });
  it("uses the check on both ways into bank settings and nowhere a weaker one", () => {
    const code = readFileSync("src/lib/stripe-connect.functions.ts", "utf8");
    expect((code.match(/await assertPayoutStepUp\(/g) ?? []).length).toBe(2);
    expect(code).not.toMatch(/twoStepFresh\(/);
  });
  it("tells unknown apart from removed when watching the payout destination", () => {
    expect(payoutDestinationRef({ id: "acct_1" })).toBeUndefined();
    expect(payoutDestinationRef({ id: "acct_1", external_accounts: { data: [] } })).toBeNull();
    expect(payoutDestinationRef({ id: "acct_1", external_accounts: { data: [{ id: "ba_1", default_for_currency: true, currency: "usd" }] } })).toBe("ba_1");
  });
});
