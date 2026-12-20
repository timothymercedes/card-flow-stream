import { describe, expect, it } from "vitest";
import { preloadAllowed, preloadTargets } from "./navPreload";

describe("getting the main pages ready ahead of a tap", () => {
  it("skips the page already open", () => {
    expect(preloadTargets("/live")).toEqual(["/", "/market", "/feed", "/messages"]);
    expect(preloadTargets("/")).not.toContain("/");
    expect(preloadTargets("/feed/")).not.toContain("/feed");
  });
  it("fetches nothing early on data-saving or very slow connections", () => {
    expect(preloadAllowed({ saveData: true, effectiveType: "4g" })).toBe(false);
    expect(preloadAllowed({ effectiveType: "2g" })).toBe(false);
    expect(preloadAllowed({ effectiveType: "slow-2g" })).toBe(false);
  });
  it("is allowed on ordinary connections and where the browser gives no hint", () => {
    expect(preloadAllowed({ effectiveType: "4g" })).toBe(true);
    expect(preloadAllowed({ effectiveType: "3g" })).toBe(true);
    expect(preloadAllowed(undefined)).toBe(true);
  });
});
