import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { assertLiveSellerSalesOpen, liveSellerSalesOpen, mayPersistMarketplacePayment, paymentEnvironment, paymentState, refundConfirmed } from "./paymentConfirmation";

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
    const gate = src.indexOf('assertLiveSellerSalesOpen(process.env["LIVE_SELLER_SALES_RELEASED"])');
    expect(gate).toBeGreaterThan(-1);
    expect(gate).toBeLessThan(src.indexOf("const stripe = createStripeClient(data.environment)"));
  });
  it("guards live-show automatic charges", () => {
    const src = read("./auctionCharge.functions.ts");
    const fn = src.slice(src.indexOf("async function performCharge"));
    expect(fn.indexOf("liveSellerSalesOpen(")).toBeGreaterThan(-1);
    expect(fn.indexOf("liveSellerSalesOpen(")).toBeLessThan(fn.indexOf("getStripe()"));
  });
  it("guards every offer path that authorizes or captures money, but not releases", () => {
    const src = read("./offers.functions.ts");
    for (const name of ["createOffer", "acceptOffer", "buyerAcceptCounter", "buyerCounterBack"]) {
      const body = src.slice(src.indexOf(`export const ${name} =`));
      const end = body.indexOf("\nexport const ", 10);
      expect(body.slice(0, end === -1 ? undefined : end), name).toContain("getStripeClientForCharge()");
    }
    for (const name of ["cancelOffer", "declineOffer", "buyerDeclineCounter"]) {
      const body = src.slice(src.indexOf(`export const ${name} =`));
      expect(body.slice(0, body.indexOf("\nexport const ", 10)), name).not.toContain("getStripeClientForCharge()");
    }
    expect(read("./createOffer.functions.ts")).toContain('assertLiveSellerSalesOpen(process.env["LIVE_SELLER_SALES_RELEASED"])');
  });
});

describe("refunds are complete only when Stripe confirms", () => {
  it("accepts a succeeded refund", () => expect(refundConfirmed("succeeded")).toBe(true));
  it("does not treat pending, failed, cancelled or unknown refunds as complete", () => {
    for (const v of ["pending", "requires_action", "failed", "canceled", "", null, undefined]) expect(refundConfirmed(v)).toBe(false);
  });
});

