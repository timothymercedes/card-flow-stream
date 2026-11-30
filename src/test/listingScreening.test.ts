import { describe, it, expect } from "vitest";
import { decideVerdict, publishAfterScreen } from "@/lib/listingScreening";

describe("listing screening", () => {
  it("low scores publish", () => { expect(decideVerdict({ risk_score: 10 }).verdict).toBe("allow"); expect(publishAfterScreen("allow")).toBe(true); });
  it("mid scores go to human review and stay hidden", () => { expect(decideVerdict({ risk_score: 60 }).verdict).toBe("review"); expect(publishAfterScreen("review")).toBe(false); });
  it("very high scores block", () => { expect(decideVerdict({ risk_score: 92 }).verdict).toBe("block"); expect(publishAfterScreen("block")).toBe(false); });
  it("outages never punish sellers", () => { expect(publishAfterScreen("unchecked")).toBe(true); });
  it("drops unknown categories and clamps scores", () => { const r = decideVerdict({ risk_score: 400, categories: ["counterfeit", "bogus", "none"] }); expect(r.riskScore).toBe(100); expect(r.categories).toEqual(["counterfeit"]); });
});
