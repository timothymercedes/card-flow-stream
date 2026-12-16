import { describe, expect, it } from "vitest";
import { pickupPlaceReady } from "@/lib/pickupPlaceForm";
const ok = { label: "the store", address: "205 Marine Dr", city: "Buffalo", state: "NY", postalCode: "14202", areaLabel: "Downtown Buffalo" };
describe("in-listing pickup address", () => {
  it("accepts a complete US address", () => expect(pickupPlaceReady(ok)).toBe(true));
  it("refuses a bad ZIP or state", () => { expect(pickupPlaceReady({ ...ok, postalCode: "142" })).toBe(false); expect(pickupPlaceReady({ ...ok, state: "New York" })).toBe(false); });
  it("requires a public area so the exact address stays private", () => expect(pickupPlaceReady({ ...ok, areaLabel: "" })).toBe(false));
});
