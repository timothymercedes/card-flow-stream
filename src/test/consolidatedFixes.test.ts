// Rules from the Dec 18 2026 consolidated production fixes, each taken from the Owner's wording.
import { describe, expect, it } from "vitest";
import { cardDeclineReason, CARD_DECLINE_FALLBACK } from "@/lib/cardDecline";
import { canPreferRecoveryCard, cardExpired, distinctCards, timeLeftLabel, unnamedItemTitle, winDisplayTitle } from "@/lib/paymentRecovery";
import { isOverdue, isPaidSaleNotice, needsFulfillment, paidSaleBody, paidSaleLink, paidSaleOrderId, saleSoundAllowed, saleSource } from "@/lib/paidSaleNotice";
import { sellerSalesSummary } from "@/lib/sellerOrderMoney";
import { isUnpaidWin, orderFromSource, orderProgress, orderSource, type OrderListRow } from "@/lib/orderList";
import { buyerServiceRate, liveBuyerService } from "@/lib/shippingMargin";

const row = (o: Partial<OrderListRow>): OrderListRow => ({ status: "pending", payment_status: "awaiting_payment", ...o } as OrderListRow);

describe("in-show payment recovery", () => {
  it("never prefers a card before the bank challenge is accepted", () => {
    for (const status of ["requires_action", "failed"]) expect(canPreferRecoveryCard(status)).toBe(false);
    for (const status of ["paid", "authorized", "processing"]) expect(canPreferRecoveryCard(status)).toBe(true);
  });
  it("tells the buyer exactly why the card failed", () => {
    expect(cardDeclineReason({ code: "card_declined", decline_code: "insufficient_funds" })).toMatch(/insufficient funds/i);
    expect(cardDeclineReason({ code: "expired_card" })).toMatch(/expired/i);
    expect(cardDeclineReason({ code: "incorrect_cvc" })).toMatch(/security code/i);
  });
  it("never repeats a fraud or stolen-card code to the buyer", () => {
    for (const decline_code of ["stolen_card", "lost_card", "fraudulent", "pickup_card"]) expect(cardDeclineReason({ code: "card_declined", decline_code })).toBe(CARD_DECLINE_FALLBACK);
  });
  it("does not call a non-card failure a card decline", () => {
    expect(cardDeclineReason({ type: "api_error", message: "boom" })).toBeNull();
    expect(cardDeclineReason(null)).toBeNull();
  });
  it("offers the same saved card once, preferred copy first", () => {
    const cards = distinctCards([
      { id: "a", brand: "visa", last4: "4242", exp_month: 1, exp_year: 2030, is_default: false, created_at: "2026-01-01" },
      { id: "b", brand: "visa", last4: "4242", exp_month: 1, exp_year: 2030, is_default: true, created_at: "2025-01-01" },
      { id: "c", brand: "mastercard", last4: "8106", exp_month: 2, exp_year: 2031, is_default: false, created_at: "2026-12-18" },
    ]);
    expect(cards.map((c) => c.id)).toEqual(["b", "c"]);
  });
  it("marks an expired card and counts down the payment time", () => {
    const now = new Date("2026-12-18T12:00:00Z");
    expect(cardExpired({ exp_month: 11, exp_year: 2026 }, now)).toBe(true);
    expect(cardExpired({ exp_month: 12, exp_year: 2026 }, now)).toBe(false);
    expect(timeLeftLabel("2026-12-18T12:04:05Z", now.getTime())).toBe("4m 05s");
    expect(timeLeftLabel("2026-12-18T11:00:00Z", now.getTime())).toBeNull();
  });
  it("never shows a win as “Bid #1”", () => {
    expect(winDisplayTitle("Bid #1", "Friday Night Pulls")).toBe("Friday Night Pulls · Item 1");
    expect(winDisplayTitle("Bid #3")).toBe("Live auction win · Item 3");
    expect(winDisplayTitle("Charizard ex")).toBe("Charizard ex");
    expect(unnamedItemTitle("Friday Night Pulls", 2)).not.toMatch(/Bid #/);
    expect(unnamedItemTitle("", 2)).not.toMatch(/Bid #/);
  });
});

describe("paid-sale alerts", () => {
  const id = "11111111-2222-3333-4444-555555555555";
  it("names the item, the item price without shipping, the source and the order number", () => {
    const body = paidSaleBody({ id, title: "Dragonite", amount: 4.6, shipping_amount: 1.6, order_number: "PB-001079" });
    expect(body).toContain("Dragonite"); expect(body).toContain("$3.00"); expect(body).toContain("Marketplace"); expect(body).toContain("PB-001079");
    expect(saleSource({ stream_id: "s", company_retail: false })).toBe("Live Auction");
    expect(saleSource({ stream_id: null, company_retail: true })).toBe("PB Store");
  });
  it("recognises only the paid-sale notice and opens that order", () => {
    expect(isPaidSaleNotice({ type: "sale", link: paidSaleLink(id) })).toBe(true);
    expect(isPaidSaleNotice({ type: "sale", link: "/store#orders" })).toBe(false);
    expect(isPaidSaleNotice({ type: "payment_pending", link: paidSaleLink(id) })).toBe(false);
    expect(paidSaleOrderId(paidSaleLink(id))).toBe(id);
    expect(paidSaleOrderId("/store?section=orders&order=nope")).toBeNull();
  });
  it("keeps the sale sound silent when switched off or in quiet hours", () => {
    const at = new Date("2026-12-18T03:00:00Z");
    expect(saleSoundAllowed({ event_prefs: { sales: { sound: false } }, timezone: "UTC", quiet_start: null, quiet_end: null } as never, at)).toBe(false);
    expect(saleSoundAllowed({ event_prefs: {}, timezone: "UTC", quiet_start: "22:00", quiet_end: "07:00" } as never, at)).toBe(false);
    expect(saleSoundAllowed({ event_prefs: {}, timezone: "UTC", quiet_start: null, quiet_end: null } as never, at)).toBe(true);
  });
  it("counts only paid orders as waiting to ship", () => {
    expect(needsFulfillment({ status: "pending", payment_status: "awaiting_payment" })).toBe(false);
    expect(needsFulfillment({ status: "pending", payment_status: "paid" })).toBe(true);
    expect(needsFulfillment({ status: "shipped", payment_status: "paid" })).toBe(false);
    const now = Date.parse("2026-12-18T12:00:00Z");
    expect(isOverdue({ status: "pending", payment_status: "paid", shipping_due_at: "2026-12-17T12:00:00Z" }, now)).toBe(true);
    expect(isOverdue({ status: "pending", payment_status: "awaiting_payment", shipping_due_at: "2026-12-17T12:00:00Z" }, now)).toBe(false);
  });
});

describe("seller figures", () => {
  const base = { shipping_amount: 0, commission_amount: 0.15 };
  it("keeps unpaid orders out of every figure", () => {
    const s = sellerSalesSummary([{ ...base, amount: 3, status: "pending", payment_status: "awaiting_payment" }, { ...base, amount: 3, status: "pending", payment_status: "failed" }]);
    expect(s).toEqual({ grossPaid: 0, refunds: 0, netSales: 0, fees: 0, commission: 0, processing: 0, earnings: 0, pending: 0, shippingCollected: 0, processingNotCharged: 0 });
  });
  it("retains the current and historical partial refund status in paid sales", () => {
    for (const payment_status of ["partial_refund", "partially_refunded"]) {
      const s = sellerSalesSummary([{ ...base, amount: 10, status: "delivered", payment_status, refunded_amount: 2 }]);
      expect(s.grossPaid).toBe(10); expect(s.refunds).toBe(2); expect(s.netSales).toBe(8);
    }
  });
  it("keeps a refunded sale in gross paid sales and takes it out of net sales and earnings", () => {
    const s = sellerSalesSummary([
      { ...base, amount: 3, status: "delivered", payment_status: "paid", paid_at: "2026-12-18T21:45:00Z" },
      { ...base, amount: 3, status: "cancelled", payment_status: "refunded", paid_at: "2026-12-17T10:00:00Z" },
    ]);
    expect(s.grossPaid).toBe(6); expect(s.refunds).toBe(3); expect(s.netSales).toBe(3);
    expect(s.fees).toBe(0.15); expect(s.earnings).toBe(2.85); expect(s.pending).toBe(0);
  });
});

describe("one orders list", () => {
  it("sends an unpaid auction win to Payment Required and nowhere near the cart", () => {
    expect(isUnpaidWin(row({ stream_id: "s" }))).toBe(true);
    expect(isUnpaidWin(row({ stream_id: "s", payment_status: "failed" }))).toBe(true);
    expect(isUnpaidWin(row({ stream_id: "s", payment_status: "paid" }))).toBe(false);
    expect(isUnpaidWin(row({ stream_id: null }))).toBe(false);
    expect(isUnpaidWin(row({ stream_id: "s", status: "cancelled" }))).toBe(false);
  });
  it("tells Marketplace, Live Auctions and PB Store orders apart", () => {
    expect(orderSource(row({}))).toBe("marketplace");
    expect(orderSource(row({ stream_id: "s" }))).toBe("live");
    expect(orderSource(row({ company_retail: true }))).toBe("pb_store");
    expect(orderFromSource(row({ stream_id: "s" }), "marketplace")).toBe(false);
    expect(orderFromSource(row({ stream_id: "s" }), "all")).toBe(true);
  });
  it("shows no progress before payment and each stage after it", () => {
    expect(orderProgress(row({})).map((s) => s.state)).toEqual(["current", "todo", "todo", "todo", "todo", "todo", "todo"]);
    expect(orderProgress(row({ payment_status: "paid", status: "shipped", packed_at: "2026-12-18T10:00:00Z", label_purchased_at: "2026-12-18T10:10:00Z", first_scan_at: "2026-12-18T11:00:00Z" })).map((s) => s.state)).toEqual(["done", "done", "done", "done", "current", "todo", "todo"]);
    expect(orderProgress(row({ payment_status: "refunded" }))).toEqual([]);
  });
});

describe("buyer-paid faster shipping", () => {
  const rates = [
    { provider: "USPS", service: "Ground Advantage", amount: 5, days: 5 },
    { provider: "USPS", service: "Priority Mail", amount: 9, days: 2 },
    { provider: "UPS", service: "2nd Day Air", amount: 14, days: 2 },
  ] as never[];
  it("reads a paid choice only from a real checkout", () => {
    expect(liveBuyerService({ environment: "live", carrier: "USPS", service: "Priority Mail", days: 2 })).toEqual({ carrier: "USPS", service: "Priority Mail", days: 2 });
    expect(liveBuyerService({ environment: "sandbox", carrier: "USPS", service: "Priority Mail" })).toBeNull();
    expect(liveBuyerService(null)).toBeNull();
  });
  it("buys the service the buyer paid for, or one at least as fast, never a slower one", () => {
    expect(buyerServiceRate(rates, { carrier: "USPS", service: "Priority Mail", days: 2 })).toMatchObject({ service: "Priority Mail" });
    expect(buyerServiceRate(rates, { carrier: "FedEx", service: "2Day", days: 2 })).toMatchObject({ service: "Priority Mail" });
    expect(buyerServiceRate(rates, { carrier: "FedEx", service: "Overnight", days: 1 })).toBeNull();
    expect(buyerServiceRate(rates, { carrier: "FedEx", service: "Overnight", days: null })).toBeNull();
  });
});
