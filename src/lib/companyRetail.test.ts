import { describe, expect, it } from "vitest";
import { cartGroupIsRetail, cartGroupKey, cartGroupSeller, companyRetailCheckout, COMPANY_RETAIL_ORDER_ACCOUNTING } from "./companyRetail";

describe("PB Store company retail", () => {
  it("a checkout is retail only when every order is PB Store; a mix must be split", () => {
    expect(companyRetailCheckout([{ company_retail: true }, { company_retail: true }])).toBe("all");
    expect(companyRetailCheckout([{ company_retail: false }, {}])).toBe("none");
    expect(companyRetailCheckout([{ company_retail: true }, { company_retail: false }])).toBe("mixed");
  });
  it("the cart never groups a staff member's own listings with the PB Store items they posted", () => {
    const own = cartGroupKey({ seller_id: "s1", company_retail: false }), hub = cartGroupKey({ seller_id: "s1", company_retail: true });
    expect(own).not.toBe(hub);
    expect([cartGroupSeller(own), cartGroupSeller(hub)]).toEqual(["s1", "s1"]);
    expect([cartGroupIsRetail(own), cartGroupIsRetail(hub)]).toEqual([false, true]);
  });
  it("a PB Store order records no commission, no seller earnings and no payout account", () => {
    expect(COMPANY_RETAIL_ORDER_ACCOUNTING).toMatchObject({ commission_amount: 0, seller_payout_amount: 0, seller_stripe_account_id: null });
  });
});
