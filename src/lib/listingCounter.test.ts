import { describe, expect, it } from "vitest";
import { buyerAnswerResult, buyerOfferState, counterCheck, counterWindowHours, sellerCounterResult , buyerCounterCheck, buyerCounterResult } from "./listingCounter";

describe("Marketplace counteroffers", () => {
  it("a counteroffer must be higher than the buyer's offer", () => {
    expect(counterCheck(4000, "40.00").ok).toBe(false);
    expect(counterCheck(4000, "39.99").ok).toBe(false);
    expect(counterCheck(4000, "40.01")).toEqual({ ok: true, cents: 4001 });
  });
  it("refuses anything that is not a plain dollars-and-cents price", () => {
    for (const bad of ["", "abc", "-50", "45.999", "1e3", "45,00"]) expect(counterCheck(100, bad).ok).toBe(false);
  });
  it("keeps the response length the buyer chose: 1, 2, 6, 12 or 24 hours, never 48", () => {
    const at = "2026-12-08T10:00:00Z";
    expect(counterWindowHours(at, "2026-12-08T11:00:00Z")).toBe(1);
    expect(counterWindowHours(at, "2026-12-08T16:00:00Z")).toBe(6);
    expect(counterWindowHours(at, "2026-12-09T10:00:00Z")).toBe(24);
    expect(counterWindowHours(at, "2026-12-10T10:00:00Z")).toBe(24);
  });
  it("only the database's yes counts as a sent counteroffer", () => {
    expect(sellerCounterResult({ ok: true }).ok).toBe(true);
    expect(sellerCounterResult(null).ok).toBe(false);
    expect(sellerCounterResult({ ok: "true" }).ok).toBe(false);
    expect(sellerCounterResult({ ok: false, reason: "being_purchased" }).message).toMatch(/Another buyer is paying/);
  });
  it("a buyer is never told a changed price was accepted", () => {
    const r = buyerAnswerResult({ ok: false, reason: "amount_changed", counter_amount: 55 }, true);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/not charged/);
  });
  it("accepting a counteroffer starts the 30-minute payment window", () => {
    expect(buyerAnswerResult({ ok: true }, true).message).toMatch(/30 minutes/);
    expect(buyerAnswerResult({ ok: true }, false).message).toBe("Counteroffer declined.");
  });
  it("an open offer past its time shows as expired, and accepted is not paid until the order is", () => {
    const now = Date.parse("2026-12-08T12:00:00Z");
    expect(buyerOfferState({ status: "countered", expires_at: "2026-12-08T11:59:00Z" }, false, now)).toBe("expired");
    expect(buyerOfferState({ status: "countered", expires_at: "2026-12-08T13:00:00Z" }, false, now)).toBe("counter");
    expect(buyerOfferState({ status: "accepted" }, false, now)).toBe("accepted");
    expect(buyerOfferState({ status: "accepted" }, true, now)).toBe("paid");
  });
});

describe("why a hold ended", () => {
  it("names a buyer cancellation and an unpaid expiry differently", async () => {
    const { historyLabel } = await import("./listingCounter");
    expect(historyLabel("released", "cancelled")).toBe("Buyer cancelled — hold released");
    expect(historyLabel("released", "expired")).toBe("Not paid in time — hold released");
    expect(historyLabel("released")).toBe("Hold released — sale not completed");
    expect(historyLabel("expired", "expired")).toBe("Expired");
  });
});

describe("the buyer's own counteroffer", () => {
  it("must sit between the buyer's last offer and the seller's price", () => {
    expect(buyerCounterCheck(6000, 7500, "70.00")).toEqual({ ok: true, cents: 7000 });
    expect(buyerCounterCheck(6000, 7500, "60.00").ok).toBe(false);
    expect(buyerCounterCheck(6000, 7500, "75.00").ok).toBe(false);
    expect(buyerCounterCheck(6000, 7500, "abc").ok).toBe(false);
  });
  it("counts as sent only when the database says so", () => {
    expect(buyerCounterResult({ ok: true }).ok).toBe(true);
    expect(buyerCounterResult({ ok: false, reason: "counter_out_of_range" }).message).toMatch(/higher than your last offer/);
    expect(buyerCounterResult(null).ok).toBe(false);
  });
});
