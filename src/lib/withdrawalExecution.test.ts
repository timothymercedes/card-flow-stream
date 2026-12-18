import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { chooseDestination, classifyProviderError, providerBalanceDecision, withdrawalLabel, sellerMaySendNow, withdrawalRequestsOpen, withdrawalSenderOpen, withdrawalSenderScope } from "./withdrawalExecution";

const PROD = "https://yklpitgmqyclscnsswte.supabase.co";
const acct = (over: Record<string, unknown> = {}) => ({
  id: "acct_1", payouts_enabled: true, metadata: { seller_id: "s1" }, settings: { payouts: { schedule: { interval: "manual" } } },
  external_accounts: { data: [{ id: "ba_1", last4: "6789", currency: "usd", default_for_currency: true }] }, ...over,
});

describe("withdrawal sender switch", () => {
  it("sends real bank payouts only with the Owner's setting exactly true", () => {
    expect(withdrawalSenderOpen({ mode: "live", released: "true", backendUrl: PROD })).toBe(true);
    for (const r of [undefined, "", "TRUE", "1", "yes", " true"]) expect(withdrawalSenderOpen({ mode: "live", released: r, backendUrl: PROD })).toBe(false);
  });
  it("tester-only sending pays designated test accounts and nobody else", () => {
    expect(withdrawalSenderScope({ mode: "live", released: "testers", backendUrl: PROD })).toBe("testers");
    expect(withdrawalSenderScope({ mode: "live", released: "true", backendUrl: PROD })).toBe("all");
    for (const r of [undefined, "", "Testers", "tester", "true,testers"]) expect(withdrawalSenderScope({ mode: "live", released: r, backendUrl: PROD })).toBe("off");
    const list = new Set(["tester-seller"]);
    expect(sellerMaySendNow(list, "tester-seller")).toBe(true);
    expect(sellerMaySendNow(list, "another-seller")).toBe(false);
    expect(sellerMaySendNow(new Set(), "tester-seller")).toBe(false);
    expect(sellerMaySendNow(null, "another-seller")).toBe(true);
  });
  it("a withdrawal outside the test list is left untouched before any read or provider call", async () => {
    const { sendWithdrawal } = await import("./withdrawalSender.server");
    const never = () => { throw new Error("must not be reached"); };
    const deps = { db: { rpc: never, from: never }, provider: { accounts: { retrieve: never }, balance: { retrieve: never }, payouts: { create: never, retrieve: never, list: never } }, mode: "live" as const, worker: "test", onlySellers: new Set(["tester-seller"]) };
    expect(await sendWithdrawal("w1", "another-seller", deps as never)).toEqual({ id: "w1", outcome: "waiting", reason: "sender_limited_to_test_accounts" });
  });
  it("sends test payouts only on records that are not the app's, and never when the mode is unknown", () => {
    expect(withdrawalSenderOpen({ mode: "test", released: undefined, backendUrl: "http://127.0.0.1:8001" })).toBe(true);
    expect(withdrawalSenderOpen({ mode: "test", released: "true", backendUrl: PROD })).toBe(false);
    expect(withdrawalSenderOpen({ mode: "test", released: "true", backendUrl: undefined })).toBe(false);
    expect(withdrawalSenderOpen({ mode: null, released: "true", backendUrl: "http://127.0.0.1:8001" })).toBe(false);
  });
  it("never takes a withdrawal request on a preview of the app's records", () => {
    expect(withdrawalRequestsOpen({ mode: "test", backendUrl: PROD })).toBe(false);
    expect(withdrawalRequestsOpen({ mode: null, backendUrl: "http://127.0.0.1:8001" })).toBe(false);
    expect(withdrawalRequestsOpen({ mode: "live", backendUrl: PROD })).toBe(true);
  });
});

describe("payout destination", () => {
  it("uses the seller's own default bank destination", () => {
    expect(chooseDestination(acct(), "s1", "acct_1")).toEqual({ ok: true, destination: "ba_1", last4: "6789" });
  });
  it("refuses an account that is not this seller's", () => {
    expect(chooseDestination(acct({ metadata: { seller_id: "other" } }), "s1", "acct_1")).toMatchObject({ ok: false, reason: "not_owner", alert: true });
    expect(chooseDestination(acct({ metadata: null }), "s1", "acct_1")).toMatchObject({ ok: false, reason: "not_owner" });
    expect(chooseDestination(acct(), "s1", "acct_2")).toMatchObject({ ok: false, reason: "not_owner" });
  });
  it("refuses while the provider pays the balance out by itself", () => {
    for (const interval of ["daily", "weekly", "monthly", undefined]) expect(chooseDestination(acct({ settings: { payouts: { schedule: { interval } } } }), "s1", "acct_1")).toMatchObject({ ok: false, reason: "payout_schedule_not_manual", alert: true });
  });
  it("refuses without payouts enabled or a default US-dollar destination", () => {
    expect(chooseDestination(acct({ payouts_enabled: false }), "s1", "acct_1")).toMatchObject({ ok: false, reason: "payouts_not_enabled" });
    expect(chooseDestination(acct({ external_accounts: { data: [] } }), "s1", "acct_1")).toMatchObject({ ok: false, reason: "no_bank_destination" });
    expect(chooseDestination(acct({ external_accounts: { data: [{ id: "ba_1", currency: "usd", default_for_currency: false }] } }), "s1", "acct_1")).toMatchObject({ ok: false, reason: "no_bank_destination" });
    expect(chooseDestination(acct({ external_accounts: { data: [{ id: "ba_1", currency: "eur", default_for_currency: true }] } }), "s1", "acct_1")).toMatchObject({ ok: false, reason: "no_bank_destination" });
  });
});

describe("provider answers", () => {
  it("sends only when the provider balance covers the amount now", () => {
    expect(providerBalanceDecision({ available: [{ amount: 1000, currency: "usd" }] }, 1000)).toBe("ok");
    expect(providerBalanceDecision({ available: [{ amount: 400, currency: "usd" }], pending: [{ amount: 700, currency: "usd" }] }, 1000)).toBe("wait");
    expect(providerBalanceDecision({ available: [{ amount: 400, currency: "usd" }], pending: [{ amount: 100, currency: "usd" }] }, 1000)).toBe("short");
    expect(providerBalanceDecision({ available: [{ amount: 5000, currency: "eur" }] }, 1000)).toBe("short");
    expect(providerBalanceDecision({ available: [{ amount: -5700, currency: "usd" }] }, 100)).toBe("short");
  });
  it("treats only a clear refusal as a refusal", () => {
    expect(classifyProviderError({ type: "StripeInvalidRequestError", statusCode: 400, code: "balance_insufficient", message: "no funds" })).toMatchObject({ kind: "refused" });
    for (const e of [
      { type: "StripeConnectionError", message: "timeout" }, { type: "StripeAPIError", statusCode: 500 }, { type: "StripeIdempotencyError", statusCode: 409 },
      { type: "StripeRateLimitError", statusCode: 429 }, { type: "StripeAuthenticationError", statusCode: 401 }, { type: "StripePermissionError", statusCode: 403 },
      { type: "StripeInvalidRequestError", statusCode: 500 }, new Error("socket hang up"), null, "x",
    ]) expect(classifyProviderError(e).kind).toBe("uncertain");
  });
  it("says Paid only for a confirmed bank payout", () => {
    expect(withdrawalLabel("completed", "paid")).toBe("Paid to your bank");
    expect(withdrawalLabel("processing", "submitted")).toBe("On its way to your bank");
    expect(withdrawalLabel("processing", "sending")).toBe("Being sent");
    expect(withdrawalLabel("processing", null)).toBe("In progress");
    expect(withdrawalLabel("failed", "returned")).toBe("Returned by your bank");
    expect(withdrawalLabel("processing", "paid")).not.toMatch(/Paid/);
  });
});

describe("the sender never transfers platform money to a seller", () => {
  it("creates only bank payouts, with a retry key and on the seller's account", () => {
    const src = readFileSync("src/lib/withdrawalSender.server.ts", "utf8").replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "");
    expect(src).not.toMatch(/transfers\s*\.\s*create/);
    expect(src.match(/payouts\s*\.\s*create/g)?.length).toBe(1);
    expect(src).toMatch(/idempotencyKey:\s*plan\.idempotency_key/);
    expect(src).toMatch(/stripeAccount:\s*plan\.account/);
  });
});
