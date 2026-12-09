import { describe, expect, it } from "vitest";
import { checkProcessingFee, stripeFeeCents } from "./stripeFeeCheck";

describe("processing fee check against Stripe", () => {
  it("accepts a recorded fee within two cents of Stripe's fee", () => {
    expect(checkProcessingFee([175], 176).status).toBe("match");
    expect(checkProcessingFee([175], 173).status).toBe("match");
  });

  it("warns when Stripe took more than the order recorded", () => {
    expect(checkProcessingFee([175], 250)).toEqual({
      status: "drift", severity: "warning", recordedCents: 175, stripeCents: 250, differenceCents: 75,
    });
  });

  it("only notes it when Stripe took less", () => {
    expect(checkProcessingFee([175], 100)).toMatchObject({ status: "drift", severity: "info", differenceCents: -75 });
  });

  it("adds up every order paid by one charge before comparing", () => {
    expect(checkProcessingFee([95, 0, 0], 95).status).toBe("match");
    expect(checkProcessingFee([60, 50], 110).status).toBe("match");
  });

  it("never reports a difference when nothing was recorded or Stripe has not settled", () => {
    expect(checkProcessingFee([null, undefined], 120).status).toBe("unknown");
    expect(checkProcessingFee([120], null).status).toBe("unknown");
  });

  it("reads Stripe's own fee and ignores other fee lines", () => {
    expect(stripeFeeCents({ fee: 500, fee_details: [{ type: "stripe_fee", amount: 120 }, { type: "application_fee", amount: 380 }] })).toBe(120);
    expect(stripeFeeCents({ fee: 88 })).toBe(88);
    expect(stripeFeeCents("txn_123")).toBeNull();
    expect(stripeFeeCents(null)).toBeNull();
  });
});
