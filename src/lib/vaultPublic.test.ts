import { describe, expect, it } from "vitest";
import { VAULT_PRIVATE_FIELDS, VAULT_PUBLIC_COLUMNS, buildVaultDiscovery, canShowOfferButton, hasPrivateVaultField, toPublicVaultItem, vaultCategories } from "./vaultPublic";

const row = (over: Record<string, unknown> = {}) => ({
  id: "c1", user_id: "u1", name: "Charizard", image_url: "https://x.test/c.jpg", category: "Pokémon", condition: "NM", visibility: "public", accept_offers: true, accept_trades: false,
  created_at: "2026-12-01T00:00:00Z", purchase_price: 500, estimated_value: 900, market_price: 950, price: 1000, custom_price: 990, pricing_details: { a: 1 }, purchased_from: "eBay", ...over,
});

describe("Vault financial privacy", () => {
  it("never asks the database for a private money field", () => {
    const cols = VAULT_PUBLIC_COLUMNS.split(",");
    for (const f of VAULT_PRIVATE_FIELDS) expect(cols).not.toContain(f);
  });
  it("drops what the owner paid, values and price notes even when the row contains them", () => {
    const item = toPublicVaultItem(row())!;
    expect(hasPrivateVaultField(item)).toBe(false);
    expect(JSON.stringify(item)).not.toMatch(/500|900|950|990|eBay/);
    expect(item.askingCents).toBeNull();
  });
  it("shows an asking price only when one was published", () => {
    expect(toPublicVaultItem(row(), { askingCents: 12_000 })!.askingCents).toBe(12_000);
    expect(toPublicVaultItem(row(), { askingCents: 0 })!.askingCents).toBeNull();
  });
  it("never shows sold or sample items", () => {
    expect(toPublicVaultItem(row({ is_sold: true }))).toBeNull();
    expect(toPublicVaultItem(row({ is_demo: true }))).toBeNull();
  });
  it("detects a private field hidden deeper in a reply", () => {
    expect(hasPrivateVaultField({ items: [{ ok: 1, nested: { estimated_value: 3 } }] })).toBe(true);
  });
});

describe("Vault discovery", () => {
  const items = [
    toPublicVaultItem(row({ id: "a", created_at: "2026-12-05T00:00:00Z" }), { ownerName: "ash", hearts: 2 })!,
    toPublicVaultItem(row({ id: "b", user_id: "u2", category: "sports cards", accept_offers: false, created_at: "2026-12-06T00:00:00Z" }), { ownerName: "bo", hearts: 9 })!,
    toPublicVaultItem(row({ id: "c", category: "pokemon", visibility: "followers", created_at: "2026-12-07T00:00:00Z" }), { ownerName: "ash" })!,
    toPublicVaultItem(row({ id: "d", visibility: "private" }), { ownerName: "ash" })!,
  ];
  it("keeps followers-only and private items out of public discovery", () => {
    const d = buildVaultDiscovery(items);
    const ids = [...d.recent, ...d.acceptingOffers, ...d.mostHearted].map((i) => i.id);
    expect(ids).not.toContain("c");
    expect(ids).not.toContain("d");
    expect(d.collections.find((c) => c.ownerId === "u1")?.items).toBe(1);
  });
  it("groups by what members actually added and orders hearts and offers", () => {
    const d = buildVaultDiscovery(items);
    expect(d.recent.map((i) => i.id)).toEqual(["b", "a"]);
    expect(d.acceptingOffers.map((i) => i.id)).toEqual(["a"]);
    expect(d.mostHearted.map((i) => i.id)).toEqual(["b", "a"]);
    expect(vaultCategories(items).find((c) => c.key === "pokemon")?.count).toBe(3);
  });
  it("shows an offer button only when the owner allows offers and the viewer is someone else, signed in", () => {
    const [a, b] = items;
    expect(canShowOfferButton(a!, "viewer")).toBe(true);
    expect(canShowOfferButton(a!, null)).toBe(false);
    expect(canShowOfferButton(a!, "u1")).toBe(false);
    expect(canShowOfferButton(b!, "viewer")).toBe(false);
  });
});

describe("Vault departments", () => {
  it("places every kind of item, not only cards", async () => {
    const { vaultDepartment } = await import("./vaultPublic");
    expect(vaultDepartment("Pokémon")).toBe("collectibles");
    expect(vaultDepartment("sports cards")).toBe("collectibles");
    expect(vaultDepartment("Sneakers")).toBe("fashion");
    expect(vaultDepartment("Watches")).toBe("fashion");
    expect(vaultDepartment("Electronics")).toBe("electronics");
    expect(vaultDepartment("sports_outdoors")).toBe("sports_outdoors");
    expect(vaultDepartment("Vinyl records")).toBe("music");
    expect(vaultDepartment("Comics")).toBe("collectibles");
    expect(vaultDepartment(null)).toBe("collectibles");
  });
  it("returns every public item when the full page asks", () => {
    const many = Array.from({ length: 34 }, (_, i) => toPublicVaultItem({ id: `i${i}`, user_id: "u1", name: `Item ${i}`, visibility: "public", created_at: `2026-12-0${(i % 9) + 1}T00:00:00Z` }, { ownerName: "ash" })!);
    expect(buildVaultDiscovery(many).recent).toHaveLength(10);
    expect(buildVaultDiscovery(many, 300).recent).toHaveLength(34);
  });
});
