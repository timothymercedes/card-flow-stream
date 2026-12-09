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

import { BUYER_COUNTER_LIMIT, NEGOTIATION_MINUTES, negotiationFacts, timeLeft, buyerCounterResult as counterReply } from "./listingCounter";

describe("negotiation window and counteroffer limit (owner rules Dec 9 2026)", () => {
  const at = (m: number) => new Date(Date.UTC(2026, 11, 9, 15, m)).toISOString();
  const step = (event: string, amountCents: number, previousCents: number | null, m: number) => ({ event, amountCents, previousCents, at: at(m) });
  it("gives one 30-minute window and three buyer counteroffers", () => {
    expect(NEGOTIATION_MINUTES).toBe(30);
    expect(BUYER_COUNTER_LIMIT).toBe(3);
  });
  it("does not count the buyer's original offer as a counteroffer", () => {
    const f = negotiationFacts([step("offered", 3500, null, 0)]);
    expect(f).toMatchObject({ started: false, originalCents: 3500, buyerCountersUsed: 0, countersLeft: 3 });
  });
  it("starts the window at the seller's first counteroffer and never moves it", () => {
    const f = negotiationFacts([step("offered", 3500, null, 0), step("seller_countered", 4200, 3500, 5), step("buyer_countered", 3800, 3500, 12), step("seller_countered", 4000, 3800, 14)]);
    expect(f.startedAt).toBe(at(5));
    expect(f).toMatchObject({ started: true, originalCents: 3500, buyerCountersUsed: 1, countersLeft: 2 });
  });
  it("leaves the buyer no counteroffer after the third", () => {
    const f = negotiationFacts([step("seller_countered", 4200, 3500, 5), step("buyer_countered", 3600, 3500, 6), step("buyer_countered", 3700, 3600, 8), step("buyer_countered", 3800, 3700, 10)]);
    expect(f.countersLeft).toBe(0);
    expect(f.originalCents).toBe(3500); // read from the first counter when the offer itself predates the record
    expect(counterReply({ ok: false, reason: "no_counters_left" }).message).toContain("all three counteroffers");
  });
  it("shows the time left against the stored deadline, and the share of the window remaining", () => {
    const start = at(5), deadline = at(35);
    expect(timeLeft(deadline, start, Date.parse(at(5)))).toMatchObject({ fraction: 1, label: "30m 00s" });
    expect(timeLeft(deadline, start, Date.parse(at(20)))).toMatchObject({ fraction: 0.5, label: "15m 00s" });
    expect(timeLeft(deadline, start, Date.parse(at(35)) - 42_000).label).toBe("42s");
    expect(timeLeft(deadline, start, Date.parse(at(40)))).toMatchObject({ leftMs: 0, fraction: 0, label: "Time is up" });
  });
});
