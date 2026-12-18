import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SALES_PAUSE_REFUSAL, isSalesPauseRefusal, salesPausedAnswer, withSalesPause } from "@/lib/listingPause";

const open = { buyOpen: true, bidOpen: true, offerOpen: true, tradeOpen: true, closed: false, buyPrice: 20 };

describe("pause on new purchases, bids and offers until the seller accepts the updated agreements", () => {
  it("offers no new purchase, bid or offer while paused, and leaves the listing's price and everything else alone", () => {
    expect(withSalesPause(open, true)).toEqual({ ...open, buyOpen: false, bidOpen: false, offerOpen: false });
  });
  it("changes nothing when the seller has accepted", () => {
    expect(withSalesPause(open, false)).toBe(open);
  });
  it("treats only a clear yes from the database as paused, so a missing step or a failed read never hides the buttons", () => {
    expect(salesPausedAnswer({ data: true, error: null })).toBe(true);
    expect(salesPausedAnswer({ data: false, error: null })).toBe(false);
    expect(salesPausedAnswer({ data: null, error: { message: "function not found" } })).toBe(false);
    expect(salesPausedAnswer({ data: true, error: { message: "x" } })).toBe(false);
    expect(salesPausedAnswer(null)).toBe(false);
  });
  it("recognises the database's refusal, word for word as the prepared database change raises it", () => {
    expect(isSalesPauseRefusal(SALES_PAUSE_REFUSAL)).toBe(true);
    expect(isSalesPauseRefusal("This listing has already sold")).toBe(false);
    expect(readFileSync("release-candidates/seller-agreement-1-1/apply.sql", "utf8")).toContain(`RAISE EXCEPTION '${SALES_PAUSE_REFUSAL}'`);
  });
});
