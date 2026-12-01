import { describe, expect, it } from "vitest";
import { isBulkLot, lotCount, lotEachLabel, lotFields, lotLabel, setLot, validateLot, validateStock } from "./bulkLots";
import { classifyShipItem, quoteShipping } from "./shippingRules";
import { listingChips } from "./listingChips";

describe("bulk lots", () => {
  const lot = { sale_format: "bulk_lot", lot_count: "200" };
  it("a lot is one listing holding several items", () => {
    expect(isBulkLot(lot)).toBe(true);
    expect(lotCount(lot)).toBe(200);
    expect(lotLabel(lot)).toBe("Bulk lot · 200 items");
    expect(isBulkLot({ brand: "DeWalt" })).toBe(false);
    expect(lotLabel({ brand: "DeWalt" })).toBeNull();
  });
  it("a lot needs a count of 2 or more", () => {
    expect(validateLot(lot)).toBeNull();
    expect(validateLot({ brand: "DeWalt" })).toBeNull();
    for (const lot_count of ["", "1", "0", "-5", "2.5", "abc"]) expect(validateLot({ sale_format: "bulk_lot", lot_count })).toMatch(/how many items/);
  });
  it("shows the price per item", () => {
    expect(lotEachLabel(50, lot)).toBe("about $0.25 each");
    expect(lotEachLabel(0, lot)).toBeNull();
    expect(lotEachLabel(50, {})).toBeNull();
  });
  it("turning the lot on or off keeps the other details", () => {
    expect(setLot({ brand: "DeWalt" }, true, "12")).toEqual({ brand: "DeWalt", sale_format: "bulk_lot", lot_count: "12" });
    expect(setLot({ brand: "DeWalt", ...lot }, false)).toEqual({ brand: "DeWalt" });
    expect(lotFields({ brand: "DeWalt", ...lot })).toEqual(lot);
  });
  it("the lot label leads the listing chips", () => {
    expect(listingChips({ condition: "NM", product_details: lot }, 2)[0]).toBe("Bulk lot · 200 items");
  });
  it("a lot of cards ships as a package at the real cost, never at the $0.80 single-card rate", () => {
    expect(classifyShipItem({ category: "pokemon", title: "Mixed commons and uncommons" })).toBe("single_card");
    const kind = classifyShipItem({ category: "pokemon", title: "Mixed commons and uncommons", bulkLot: true });
    expect(kind).toBe("bulk_lot");
    const q = quoteShipping([{ kind, quantity: 1, valueCents: 1500 }]);
    expect(q.rule).toBe("package");
    expect(q.buyerCents).toBeGreaterThan(80);
    expect(q.buyerCents).toBeGreaterThanOrEqual(q.postageCents);
    expect(classifyShipItem({ category: "tools", department: "tools", title: "Box of drill bits", bulkLot: true })).toBe("general");
  });
});

describe("several identical items in stock", () => {
  const buyNowOnly = { buyNow: true, auction: false, offers: false, trades: false };
  it("one item works with any sale type", () => {
    expect(validateStock("1", { buyNow: false, auction: true, offers: true, trades: false })).toBeNull();
  });
  it("more than one is allowed for Buy Now only", () => {
    expect(validateStock("25", buyNowOnly)).toBeNull();
    expect(validateStock("25", { ...buyNowOnly, buyNow: false, offers: true })).toMatch(/Buy Now/);
    for (const k of ["auction", "offers", "trades"] as const) expect(validateStock("25", { ...buyNowOnly, [k]: true })).toMatch(/Buy Now only/);
  });
  it("rejects counts outside 1–999", () => {
    for (const bad of ["0", "", "1000", "2.5", "abc"]) expect(validateStock(bad, buyNowOnly)).toMatch(/how many/);
  });
});
