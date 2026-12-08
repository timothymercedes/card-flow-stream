import { describe, expect, it } from "vitest";
import { TRADE_ITEM_COLUMNS, TRADE_PARTNER_CARD_COLUMNS, ownTradeCard, partnerTradeCard } from "./tradePrivacy";

const row = {
  id: "c1", name: "Charizard", image_url: "https://x/y.jpg", condition: "NM", is_graded: true, grader: "PSA", grade: 9,
  tcg_set: "Base", tcg_number: "4", market_price: 500, estimated_value: 450, purchase_price: 120, custom_price: 480,
};
const MONEY = ["market_price", "estimated_value", "purchase_price", "custom_price", "price", "graded_price", "card_value", "value"];

describe("PB Trade negotiation privacy", () => {
  it("never sends the other member's valuations or purchase price", () => {
    const card = partnerTradeCard(row);
    for (const k of MONEY) expect(card).not.toHaveProperty(k);
    expect(JSON.stringify(card)).not.toMatch(/500|450|120|480/);
  });
  it("keeps description, condition and authenticity details", () => {
    expect(partnerTradeCard(row)).toEqual({ id: "c1", name: "Charizard", image_url: "https://x/y.jpg", condition: "NM", grade: "PSA 9", set: "Base", number: "4" });
  });
  it("lets a member see their own valuation", () => {
    expect(ownTradeCard(row).value).toBe(500);
    expect(ownTradeCard({ id: "c2", name: "x", estimated_value: 30 }).value).toBe(30);
  });
  it("does not request money columns for the other member's cards or from trade records", () => {
    for (const k of MONEY) {
      expect(TRADE_PARTNER_CARD_COLUMNS.split(",").map((c) => c.trim())).not.toContain(k);
      expect(TRADE_ITEM_COLUMNS.split(",").map((c) => c.trim())).not.toContain(k);
    }
  });
});
