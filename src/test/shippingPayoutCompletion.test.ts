import { describe, expect, it } from "vitest";
import { sellerOrderMoney } from "@/lib/sellerOrderMoney";
import { carrierStep } from "@/lib/smartScan";
import { buyerAlreadyTold, orderStepNoticeType } from "@/lib/teamLiveTracking.server";
import { holdInfo } from "@/lib/payoutHolds";

describe("what the seller keeps on one order", () => {
  it("a $10.00 sale leaves $8.91 after $0.50 commission and $0.59 card processing", () => {
    const m = sellerOrderMoney({ amount: 10, shipping_amount: 0, platform_fee_cents: 50, seller_processing_fee_cents: 59, seller_payout_amount: 8.91 });
    expect(m.net).toBe(8.91);
    expect(m.commission).toBe(0.5);
    expect(m.processing).toBe(0.59);
    expect(m.gapCents).toBe(0);
  });
  it("uses the stored seller amount and reports a difference instead of hiding it", () => {
    const m = sellerOrderMoney({ amount: 10, platform_fee_cents: 0, seller_processing_fee_cents: 59, seller_payout_amount: 8.91 });
    expect(m.net).toBe(8.91);
    expect(m.gapCents).toBe(50);
  });
  it("without a stored amount, takes commission and processing off the item price, not the shipping", () => {
    const m = sellerOrderMoney({ amount: 25, shipping_amount: 5, seller_processing_fee_cents: 88 });
    expect(m.net).toBeCloseTo(20 - 1 - 0.88, 5);
    expect(m.gapCents).toBe(0);
  });
});

describe("carrier status beside Smart Scan", () => {
  it("follows the carrier from first scan to delivery", () => {
    expect(carrierStep({ shipping_status: "label_created" })).toBe("prepared");
    expect(carrierStep({ shipping_status: "shipped", first_scan_at: "2026-12-14T14:15:00Z" })).toBe("accepted");
    expect(carrierStep({ shipping_status: "in_transit", first_scan_at: "2026-12-14T14:15:00Z" })).toBe("in_transit");
    expect(carrierStep({ shipping_status: "in_transit", first_scan_at: "x" }, { tracking_status: "TRANSIT", substatus: "out_for_delivery" })).toBe("out_for_delivery");
    expect(carrierStep({ shipping_status: "delivered", carrier_delivered_at: "2026-12-16T16:35:08Z" })).toBe("delivered");
  });
  it("never calls a parcel delivered without the carrier's confirmation", () => {
    expect(carrierStep({ shipping_status: "delivered", first_scan_at: "x" })).toBe("delivered_unconfirmed");
  });
  it("shows delivery problems", () => {
    expect(carrierStep({ shipping_status: "delivery_failed" })).toBe("exception");
    expect(carrierStep({ shipping_status: "in_transit" }, { tracking_status: "TRANSIT", substatus: "address_issue" })).toBe("exception");
    expect(carrierStep({ shipping_status: "in_transit" }, { tracking_status: "RETURNED", substatus: null })).toBe("exception");
  });
});

describe("one delivery notice per scan for the buyer", () => {
  const now = Date.parse("2026-12-16T16:35:10Z");
  it("the delivery scan and the first carrier scan are already announced by the order's status step", () => {
    expect(orderStepNoticeType({ status: "DELIVERED" }, false)).toBe("order_delivered");
    expect(orderStepNoticeType({ status: "TRANSIT" }, true)).toBe("order_shipped");
  });
  it("later scans are different events and keep their own notice", () => {
    expect(orderStepNoticeType({ status: "TRANSIT" }, false)).toBeNull();
    expect(orderStepNoticeType({ status: "TRANSIT", substatus: { code: "out_for_delivery" } }, true)).toBeNull();
    expect(orderStepNoticeType({ status: "FAILURE" }, false)).toBeNull();
  });
  it("skips the second notice only when the first one for this order just arrived", () => {
    const first = [{ body: 'Your order "Test card" was delivered', created_at: "2026-12-16T16:35:08Z" }];
    expect(buyerAlreadyTold(first, "Test card", now)).toBe(true);
    expect(buyerAlreadyTold(first, "Another card", now)).toBe(false);
    expect(buyerAlreadyTold([{ body: 'Your order "Test card" was delivered', created_at: "2026-12-16T15:00:00Z" }], "Test card", now)).toBe(false);
    expect(buyerAlreadyTold([], "Test card", now)).toBe(false);
    expect(buyerAlreadyTold(first, null, now)).toBe(false);
  });
});

describe("why earnings are held", () => {
  it("explains each hold and never promises a date the system does not know", () => {
    expect(holdInfo("new_seller_screening").label).toBe("Extra review (new seller check)");
    expect(holdInfo("new_seller_screening").release).toMatch(/no fixed date/i);
    expect(holdInfo("active_dispute").action).toBeTruthy();
    expect(holdInfo("payment_awaiting_payment").label).toBe("Payment not complete");
    expect(holdInfo("something_new").label).toBe("Payout on hold");
  });
});

describe("older orders without stored figures", () => {
  it("a Live sale without a recorded processing figure takes the seller's half of the estimate", () => {
    const m = sellerOrderMoney({ amount: 100, stream_id: "s1" });
    expect(m.processing).toBeCloseTo((100 * 0.029 + 0.3) / 2, 5);
    expect(m.net).toBeCloseTo(100 - 5 - 1.6, 5);
  });
  it("reads shipping saved in cents when the dollar field is empty", () => {
    expect(sellerOrderMoney({ amount: 25, shipping_cents: 500 }).item).toBe(20);
  });
});
