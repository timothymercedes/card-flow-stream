import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { checkoutConfirmationKey, currentCheckoutMessage, controlledTestCapCents, liveSalesAccess, assertLiveSellerSalesOpen, liveSellerSalesOpen, mayPersistMarketplacePayment, paymentEnvironment, paymentState, refundConfirmed } from "./paymentConfirmation";

describe("account-scoped checkout confirmation", () => {
  const key = checkoutConfirmationKey("buyer", "session", true);
  const paid = { key, message: "Payment confirmed" };
  it("shows only the matching confirmation", () => expect(currentCheckoutMessage(paid, key)).toBe("Payment confirmed"));
  it.each([checkoutConfirmationKey("other", "session", true), checkoutConfirmationKey("buyer", "next", true), checkoutConfirmationKey("buyer", "session", false)])("clears stale confirmation for changed scope %s", next => {
    expect(currentCheckoutMessage(paid, next)).toBe("Checking payment…");
  });
});

describe("safe payment confirmation", () => {
  it("does not fulfill an unpaid completed checkout", () => expect(paymentState("unpaid")).toBe("pending"));
  it("recognizes settled payments", () => expect(paymentState("paid")).toBe("paid"));
  it("recognizes zero-payment checkouts", () => expect(paymentState("no_payment_required")).toBe("paid"));
  it("keeps test credentials in sandbox", () => expect(paymentEnvironment("pk_test_example")).toBe("sandbox"));
  it("fails closed when payment configuration is missing", () => expect(() => paymentEnvironment(undefined)).toThrow());
  it("never writes real order payment fields for test checkout", () => expect(mayPersistMarketplacePayment("sandbox")).toBe(false));
  it("allows production payment persistence only in live mode", () => expect(mayPersistMarketplacePayment("live")).toBe(true));
});

describe("real seller sales stay closed until released", () => {
  it("is closed when the setting is missing", () => expect(liveSellerSalesOpen(undefined)).toBe(false));
  it("is closed for any value other than true", () => {
    for (const v of ["", "false", "TRUE", "1", "yes", " true"]) expect(liveSellerSalesOpen(v)).toBe(false);
  });
  it("opens only for the exact released value", () => expect(liveSellerSalesOpen("true")).toBe(true));
  it("refuses a charge while closed", () => expect(() => assertLiveSellerSalesOpen(undefined)).toThrow("No charge was made"));

  // Every path that charges a buyer for a seller's item must check the release setting.
  const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
  it("guards Marketplace checkout before any Stripe client exists", () => {
    const src = read("./stripe-connect.functions.ts");
    const gate = src.indexOf('if (liveAccess === "closed") throw new Error(await liveSalesClosedMessage({ buyerId: userId, sellerId: data.sellerId }));');
    expect(src).toContain('liveSalesAccess(await controlledSalesSettings(process.env), { buyerId: userId, sellerId: data.sellerId })');
    expect(gate).toBeGreaterThan(-1);
    expect(gate).toBeLessThan(src.indexOf("const stripe = createStripeClient(data.environment)"));
  });
  it("guards live-show automatic charges", () => {
    const src = read("./auctionCharge.functions.ts");
    const fn = src.slice(src.indexOf("async function performCharge"));
    expect(fn.indexOf("sellerSalesOpenHere()")).toBeGreaterThan(-1);
    expect(fn.indexOf("sellerSalesOpenHere()")).toBeLessThan(fn.indexOf("getStripe()"));
  });
  it("guards every offer path that authorizes or captures money, but not releases", () => {
    const src = read("./offers.functions.ts");
    for (const name of ["createOffer", "acceptOffer", "buyerAcceptCounter", "buyerCounterBack"]) {
      const body = src.slice(src.indexOf(`export const ${name} =`));
      const end = body.indexOf("\nexport const ", 10);
      expect(body.slice(0, end === -1 ? undefined : end), name).toContain("await getStripeClientForCharge(");
    }
    for (const name of ["cancelOffer", "declineOffer", "buyerDeclineCounter"]) {
      const body = src.slice(src.indexOf(`export const ${name} =`));
      expect(body.slice(0, body.indexOf("\nexport const ", 10)), name).not.toContain("getStripeClientForCharge(");
    }
    expect(read("./createOffer.functions.ts")).toContain("assertSellerSalesOpenHere()");
  });
});

describe("refunds are complete only when Stripe confirms", () => {
  it("accepts a succeeded refund", () => expect(refundConfirmed("succeeded")).toBe(true));
  it("does not treat pending, failed, cancelled or unknown refunds as complete", () => {
    for (const v of ["pending", "requires_action", "failed", "canceled", "", null, undefined]) expect(refundConfirmed(v)).toBe(false);
  });
});


describe("controlled live-money testing", () => {
  const buyer = "11111111-1111-4111-8111-111111111111", seller = "22222222-2222-4222-8222-222222222222", other = "33333333-3333-4333-8333-333333333333";
  const on = { released: undefined, controlledApproved: "true", controlledAccounts: `${buyer}, ${seller.toUpperCase()}` };
  it("stays closed without the owner's approval, whatever accounts are listed", () => {
    for (const controlledApproved of [undefined, "", "TRUE", "1", "yes"]) expect(liveSalesAccess({ ...on, controlledApproved }, { buyerId: buyer, sellerId: seller })).toBe("closed");
  });
  it("opens only when both the buyer and the seller are listed test accounts", () => {
    expect(liveSalesAccess(on, { buyerId: buyer, sellerId: seller })).toBe("controlled");
    expect(liveSalesAccess(on, { buyerId: other, sellerId: seller })).toBe("closed");
    expect(liveSalesAccess(on, { buyerId: buyer, sellerId: other })).toBe("closed");
    expect(liveSalesAccess(on, { buyerId: buyer, sellerId: buyer })).toBe("closed");
    expect(liveSalesAccess({ ...on, controlledAccounts: undefined }, { buyerId: buyer, sellerId: seller })).toBe("closed");
    expect(liveSalesAccess({ ...on, controlledAccounts: "*, all" }, { buyerId: buyer, sellerId: seller })).toBe("closed");
  });
  it("does not open real sales for the public", () => {
    expect(liveSalesAccess(on, { buyerId: other, sellerId: "44444444-4444-4444-8444-444444444444" })).toBe("closed");
    expect(liveSalesAccess({ ...on, released: "true" }, { buyerId: other, sellerId: seller })).toBe("open");
  });
  it("supports both authorized Admin buyers without activating charges", () => {
    const owner = "cebe3c3a-e2ec-4e1f-810d-da8b011da8f6";
    const admins = ["1842c2fb-fbc4-4be1-8030-d381e446cb3a", "fb78ba86-4c33-4daf-a9b9-dfa7626ce048"];
    const settings = { released: undefined, controlledApproved: undefined, controlledAccounts: [owner, ...admins].join(",") };
    for (const admin of admins) {
      expect(liveSalesAccess(settings, { buyerId: admin, sellerId: owner })).toBe("closed");
      expect(liveSalesAccess({ ...settings, controlledApproved: "true" }, { buyerId: admin, sellerId: owner })).toBe("controlled");
    }
    expect(liveSalesAccess({ ...settings, controlledApproved: "true" }, { buyerId: buyer, sellerId: owner })).toBe("closed");
  });
  it("limits a test payment to $25 unless a valid limit is set", () => {
    expect(controlledTestCapCents(undefined)).toBe(2500);
    expect(controlledTestCapCents("1000")).toBe(1000);
    for (const bad of ["0", "-5", "999999", "abc", "10.5"]) expect(controlledTestCapCents(bad)).toBe(2500);
  });
});

import { cancellationPaymentProblem } from './paymentConfirmation';
describe('processing payments stay open for reconciliation', () => {
  it.each(['processing','authorized'])('refuses cancellation of %s money', status => { expect(cancellationPaymentProblem(status)).toContain('reconciled'); });
  it('leaves confirmed and genuinely unpaid payments on their existing paths', () => { expect(cancellationPaymentProblem('paid')).toBeNull(); expect(cancellationPaymentProblem('awaiting_payment')).toBeNull(); });
});
