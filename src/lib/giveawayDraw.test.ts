import { describe, expect, it } from "vitest";
import { isMissingDrawFunction } from "./giveawayDraw";

describe("giveaway draw fallback", () => {
  it("falls back only when the database draw step is not installed", () => {
    expect(isMissingDrawFunction({ code: "PGRST202", message: "Could not find the function" })).toBe(true);
    expect(isMissingDrawFunction({ code: "42883", message: "function does not exist" })).toBe(true);
  });
  it("never falls back to a browser-chosen winner when the database refuses the draw", () => {
    expect(isMissingDrawFunction({ code: "42501", message: "Only the host can draw this giveaway" })).toBe(false);
    expect(isMissingDrawFunction({ code: "P0001", message: "Giveaway not found" })).toBe(false);
    expect(isMissingDrawFunction({ message: "network error" })).toBe(false);
    expect(isMissingDrawFunction(null)).toBe(false);
  });
});
