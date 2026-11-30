import { describe, it, expect } from "vitest";
import { decideVerdict, publishAfterScreen } from "@/lib/listingScreening";

describe("listing screening", () => {
  it("low scores publish", () => { expect(decideVerdict({ risk_score: 10 }).verdict).toBe("allow"); expect(publishAfterScreen("allow")).toBe(true); });
  it("mid scores go to human review and stay hidden", () => { expect(decideVerdict({ risk_score: 60 }).verdict).toBe("review"); expect(publishAfterScreen("review")).toBe(false); });
  it("very high scores block", () => { expect(decideVerdict({ risk_score: 92 }).verdict).toBe("block"); expect(publishAfterScreen("block")).toBe(false); });
  it("outages never punish sellers", () => { expect(publishAfterScreen("unchecked")).toBe(true); });
  it("drops unknown categories and clamps scores", () => { const r = decideVerdict({ risk_score: 400, categories: ["counterfeit", "bogus", "none"] }); expect(r.riskScore).toBe(100); expect(r.categories).toEqual(["counterfeit"]); });
});

import { applyDuplicateImage as dupImg, isPlausibleTracking as okTracking } from "@/lib/listingScreening";
describe("duplicate photo and tracking checks", () => {
  it("sends a reused photo to human review even when the AI allowed it", () => {
    const r = dupImg({ verdict: "allow", riskScore: 5, categories: [], reasons: "" });
    expect(r.verdict).toBe("review");
    expect(r.categories).toContain("duplicate_image");
  });
  it("keeps a blocked listing blocked", () => {
    expect(dupImg({ verdict: "block", riskScore: 90, categories: [], reasons: "" }).verdict).toBe("block");
  });
  it("accepts real-looking tracking numbers", () => {
    expect(okTracking("9400 1000 0000 0000 0012 34")).toBe(true);
    expect(okTracking("1Z999AA10123456784")).toBe(true);
  });
  it("refuses junk tracking numbers", () => {
    for (const t of ["1234", "11111111111", "123456789", "987654321", "TEST12345678", "abc$%^12345"]) expect(okTracking(t)).toBe(false);
  });
});
