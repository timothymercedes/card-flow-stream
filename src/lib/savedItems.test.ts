import { describe, expect, it } from "vitest";
import { savedBazaarStatus, savedListingStatus, savedVaultStatus } from "./savedItems";
describe("saved item price and availability", () => {
  it("shows the current price and what is left of a fixed-price product", () => {
    expect(savedListingStatus({ price: 12.5, quantity: 3, sold_count: 1 })).toEqual({ price: "$12.50", label: "2 available", tone: "ok" });
    expect(savedListingStatus({ buy_now_price: 4, quantity: 1, sold_count: 1 }).label).toBe("Sold out");
    expect(savedListingStatus({ price: 4, quantity: 2, sold_count: 0, closed_at: "2026-12-01T00:00:00Z" }).label).toBe("Sold out");
  });
  it("prices a product with options from its lowest option in stock", () => {
    const v = (price_cents: number, quantity: number, is_active = true) => ({ price_cents, quantity, is_active });
    expect(savedBazaarStatus([v(900, 0), v(1200, 4), v(1500, 2)])).toEqual({ price: "From $12.00", label: "In stock", tone: "ok" });
    expect(savedBazaarStatus([v(900, 0)])).toEqual({ price: "$9.00", label: "Sold out", tone: "muted" });
    expect(savedBazaarStatus([v(900, 5, false)]).label).toBe("Unavailable");
  });
  it("says how a Vault item can be had", () => {
    expect(savedVaultStatus({ askingCents: 2500 })).toEqual({ price: "$25.00", label: "For sale", tone: "ok" });
    expect(savedVaultStatus({ acceptsOffers: true }).label).toBe("Open to offers");
    expect(savedVaultStatus({ openForTrade: true }).label).toBe("Open for trade");
    expect(savedVaultStatus({}).label).toBe("On display — not for sale");
  });
});
