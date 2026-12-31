import { describe, expect, it } from "vitest";
import { offerOrdersSince } from "@/lib/acceptedOfferOrder";

describe("which orders belong to an accepted offer", () => {
  it("ignores a purchase of the same listing made before the offer was sent", () => {
    const since = offerOrdersSince("2026-12-31T18:10:44.446Z");
    expect("2026-12-31T17:26:06.000Z" >= since).toBe(false); // earlier, already delivered purchase
    expect("2026-12-31T18:20:00.000Z" >= since).toBe(true); // the offer's own order
  });
  it("looks at every order when the offer time cannot be read", () => {
    expect(offerOrdersSince(null)).toBe("1970-01-01T00:00:00.000Z");
    expect(offerOrdersSince("not a date")).toBe("1970-01-01T00:00:00.000Z");
  });
});
