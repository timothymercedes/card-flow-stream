import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkoutNoticeStep, MISSING_LIVE_PAYMENT_NOTICES, paymentNoticeKey } from "./paymentNotices";

const intent = (status: string, livemode = true) => async () => ({ id: "pi_1", livemode, status });
const never = async () => { throw new Error("the payment must not be read"); };

describe("payment notices", () => {
  it("has a step in the app for each of the nine notice types the real destination still lacks", () => {
    const source = readFileSync("src/lib/stripeWebhook.server.ts", "utf8") + readFileSync("src/lib/paymentNotices.ts", "utf8");
    expect(MISSING_LIVE_PAYMENT_NOTICES).toHaveLength(9);
    for (const type of MISSING_LIVE_PAYMENT_NOTICES) expect(source.includes(`case "${type}"`) || source.includes(`type === "${type}"`), type).toBe(true);
  });
  it("settles a completed checkout only when the payment itself succeeded", async () => {
    expect(await checkoutNoticeStep("checkout.session.completed", { payment_status: "paid", payment_intent: "pi_1" }, true, intent("succeeded"))).toMatchObject({ step: "settle" });
    expect(await checkoutNoticeStep("checkout.session.completed", { payment_status: "paid", payment_intent: "pi_1" }, true, intent("processing"))).toEqual({ step: "pending" });
    expect(await checkoutNoticeStep("checkout.session.completed", { payment_status: "unpaid", payment_intent: "pi_1" }, true, never)).toEqual({ step: "pending" });
  });
  it("settles a delayed payment when it arrives", async () => {
    expect(await checkoutNoticeStep("checkout.session.async_payment_succeeded", { payment_status: "paid", payment_intent: { id: "pi_1" } }, true, intent("succeeded"))).toMatchObject({ step: "settle" });
  });
  it("fails the order when a delayed payment failed, but never after the payment succeeded", async () => {
    expect(await checkoutNoticeStep("checkout.session.async_payment_failed", { payment_status: "unpaid", payment_intent: "pi_1" }, true, intent("requires_payment_method"))).toMatchObject({ step: "fail" });
    expect(await checkoutNoticeStep("checkout.session.async_payment_failed", { payment_status: "unpaid", payment_intent: "pi_1" }, true, intent("succeeded"))).toEqual({ step: "pending" });
  });
  it("applies nothing when a test payment arrives for the real environment or the reverse", async () => {
    expect(await checkoutNoticeStep("checkout.session.completed", { payment_status: "paid", payment_intent: "pi_1" }, true, intent("succeeded", false))).toEqual({ step: "mismatch" });
    expect(await checkoutNoticeStep("checkout.session.async_payment_failed", { payment_intent: "pi_1" }, false, intent("canceled", true))).toEqual({ step: "mismatch" });
  });
  it("leaves every other notice to its own step", async () => {
    expect(await checkoutNoticeStep("charge.refunded", {}, true, never)).toEqual({ step: "pass" });
    expect(await checkoutNoticeStep("checkout.session.expired", { payment_intent: "pi_1" }, true, never)).toEqual({ step: "pass" });
  });
  it("marks the two notices the provider sends for one payment as the same payment, so it is handled once", () => {
    expect(paymentNoticeKey("payment_intent.succeeded", { id: "pi_1" })).toBe("payment:pi_1:succeeded");
    expect(paymentNoticeKey("payment_intent.succeeded", { id: "pi_2" })).not.toBe(paymentNoticeKey("payment_intent.succeeded", { id: "pi_1" }));
    expect(paymentNoticeKey("payment_intent.payment_failed", { id: "pi_1", last_payment_error: { charge: "ch_1" } })).toBe("payment:pi_1:failed:ch_1");
  });
  it("counts a second failed attempt on the same payment as a new failure, and leaves other notices on their own mark", () => {
    expect(paymentNoticeKey("payment_intent.payment_failed", { id: "pi_1", last_payment_error: { charge: "ch_2" } })).not.toBe(paymentNoticeKey("payment_intent.payment_failed", { id: "pi_1", last_payment_error: { charge: "ch_1" } }));
    // No charge on the failed attempt (failed card authentication): each notice keeps its own mark.
    expect(paymentNoticeKey("payment_intent.payment_failed", { id: "pi_1", last_payment_error: {} })).toBeNull();
    expect(paymentNoticeKey("payment_intent.payment_failed", { id: "pi_1" })).toBeNull();
    expect(paymentNoticeKey("charge.refunded", { id: "ch_1" })).toBeNull();
    expect(paymentNoticeKey("payment_intent.canceled", { id: "pi_1" })).toBeNull();
  });
});
