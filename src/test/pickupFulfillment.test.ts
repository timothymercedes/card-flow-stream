import { describe, expect, it } from "vitest";
import { geocodeUsAddress, savePlace } from "@/lib/pickupSelling.server";
import { pickupOnlyListingIds } from "@/lib/listingFulfillment.server";

const match = (zip = "14202") => (async () => new Response(JSON.stringify({ result: { addressMatches: [{ coordinates: { x: -78.88, y: 42.88 }, addressComponents: { zip } }] } }))) as unknown as typeof fetch;
const place = { id: null, label: null, address: "205 Marine Dr", city: "Buffalo", state: "NY", postalCode: "14202", areaLabel: "Downtown Buffalo", latitude: null, longitude: null };

describe("pickup address without standing there", () => {
  it("finds the map position from the address", async () => {
    expect(await geocodeUsAddress(place, match())).toEqual({ latitude: 42.88, longitude: -78.88, zip: "14202" });
  });
  it("saves with the found position", async () => {
    let args: any; const db = { rpc: async (_: string, a: any) => { args = a; return { data: "p1", error: null }; } };
    expect(await savePlace(db, "s1", place, match())).toEqual({ ok: true, id: "p1" });
    expect([args._lat, args._lng]).toEqual([42.88, -78.88]);
  });
  it("refuses an address that can't be found and never saves", async () => {
    let called = false; const db = { rpc: async () => { called = true; return { data: null, error: null }; } };
    const none = (async () => new Response(JSON.stringify({ result: { addressMatches: [] } }))) as unknown as typeof fetch;
    expect((await savePlace(db, "s1", place, none)).ok).toBe(false); expect(called).toBe(false);
  });
  it("refuses a ZIP that doesn't match the street", async () => {
    const db = { rpc: async () => ({ data: "x", error: null }) };
    expect((await savePlace(db, "s1", place, match("14216"))).ok).toBe(false);
  });
});

describe("pickup-only listings", () => {
  it("reports only listings set to pickup only", async () => {
    const db = { from: () => ({ select: () => ({ in: () => ({ eq: async () => ({ data: [{ listing_id: "a" }], error: null }) }) }) }) };
    expect([...(await pickupOnlyListingIds(db, ["a", "b"]))]).toEqual(["a"]);
  });
});
