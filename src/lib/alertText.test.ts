import { describe, it, expect } from "vitest";
import { safeAlertText } from "./alertText";

describe("safeAlertText", () => {
  it("keeps a normal title", () => {
    expect(safeAlertText("Pokemon Box Break #12")).toBe("Pokemon Box Break #12");
  });
  it("removes links, domains and markup", () => {
    const out = safeAlertText("Free cards <b>now</b> at https://evil.example/x or scam.com/login");
    expect(out).not.toMatch(/https?:|evil|scam\.com|<|>/);
  });
  it("caps length", () => {
    expect(safeAlertText("a".repeat(500), 80).length).toBeLessThanOrEqual(80);
  });
  it("strips control and direction characters", () => {
    expect(safeAlertText("hi\u202Ethere\n\u0007x")).toBe("hi there x");
  });
  it("bounds a hostile title before processing rather than reading its tail", () => {
    expect(safeAlertText("<".repeat(2048) + "Injected tail")).toBe("");
    expect(safeAlertText({ toString: () => { throw new Error("must not run"); } })).toBe("");
  });
});
