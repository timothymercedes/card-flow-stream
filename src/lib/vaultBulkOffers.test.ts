import { describe, expect, it } from "vitest";
import { bulkSummary, matchesOfferFilter, planBulkOfferChange } from "./vaultBulkOffers";

const cards = [
  { id: "a", accept_offers: false, collection_only: true },
  { id: "b", accept_offers: true, collection_only: false },
  { id: "c", accept_offers: true, accept_trades: true, collection_only: false },
  { id: "d", accept_offers: false, collection_only: true },
  { id: "e", accept_offers: true, is_sold: true },
];

describe("bulk Vault offer management", () => {
  it("changes only the selected items", () => {
    const plan = planBulkOfferChange(cards, new Set(["a", "b"]), true, new Set());
    expect(plan.patches).toEqual([{ id: "a", accept_offers: true, collection_only: false }]);
    expect(plan.unchanged).toEqual(["b"]);
  });
  it("switching offers off keeps trade settings and only then falls back to collection only", () => {
    const plan = planBulkOfferChange(cards, new Set(["b", "c"]), false, new Set());
    expect(plan.patches).toEqual([{ id: "b", accept_offers: false, collection_only: true }, { id: "c", accept_offers: false, collection_only: false }]);
  });
  it("leaves trade-locked and sold items alone and says so", () => {
    const plan = planBulkOfferChange(cards, new Set(["a", "d", "e"]), true, new Set(["d"]));
    expect(plan.patches.map((p) => p.id)).toEqual(["a"]);
    expect(plan.skippedLocked).toEqual(["d"]);
    expect(plan.skippedSold).toEqual(["e"]);
    expect(bulkSummary(plan, true)).toBe("1 item marked Accepting Offers; 1 locked in a trade and left as is; 1 already sold and left as is.");
  });
  it("filters by accepting and not accepting", () => {
    expect(cards.filter((c) => matchesOfferFilter(c, "accepting")).map((c) => c.id)).toEqual(["b", "c", "e"]);
    expect(cards.filter((c) => matchesOfferFilter(c, "not_accepting")).map((c) => c.id)).toEqual(["a", "d"]);
    expect(cards.filter((c) => matchesOfferFilter(c, "all"))).toHaveLength(5);
  });
});
