import { describe, expect, it } from "vitest";
import { sellerStampCreditCents } from "./sellerStampCredit";

describe("seller stamp credit", () => {
  it("gives the buyer's $0.80 to the seller who mails an envelope with their own stamp", () => {
    expect(sellerStampCreditCents({ buyerShippingPaidCents: 80, untrackedEnvelope: true, appLabelPurchased: false })).toBe(80);
  });
  it("gives nothing when the seller offered free shipping", () => {
    expect(sellerStampCreditCents({ buyerShippingPaidCents: 0, untrackedEnvelope: true, appLabelPurchased: false })).toBe(0);
  });
  it("gives nothing when an app label was bought (the payment covers the label)", () => {
    expect(sellerStampCreditCents({ buyerShippingPaidCents: 80, untrackedEnvelope: true, appLabelPurchased: true })).toBe(0);
  });
  it("gives nothing for tracked shipments", () => {
    expect(sellerStampCreditCents({ buyerShippingPaidCents: 475, untrackedEnvelope: false, appLabelPurchased: false })).toBe(0);
  });
  it("never credits a negative or invalid amount", () => {
    expect(sellerStampCreditCents({ buyerShippingPaidCents: -80, untrackedEnvelope: true, appLabelPurchased: false })).toBe(0);
    expect(sellerStampCreditCents({ buyerShippingPaidCents: Number.NaN, untrackedEnvelope: true, appLabelPurchased: false })).toBe(0);
  });
});
