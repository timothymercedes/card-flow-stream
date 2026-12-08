import { describe, expect, it } from "vitest";
import { REDRAW_REASONS, redrawDecisionProblem, redrawRequestProblem } from "./giveawayRedraw";

describe("giveaway redraw requests", () => {
  it("offers exactly the reasons the database accepts", () => {
    expect(REDRAW_REASONS.map((r) => r.code)).toEqual([
      "winner_ineligible", "winner_unreachable", "winner_declined", "duplicate_or_fake_account", "rules_violation", "technical_error",
    ]);
  });

  it("needs a listed reason and a documented explanation", () => {
    expect(redrawRequestProblem("", "The winner has not answered for seven days.")).toBe("Choose a reason");
    expect(redrawRequestProblem("i_prefer_my_friend", "The winner has not answered for seven days.")).toBe("Choose a reason");
    expect(redrawRequestProblem("winner_unreachable", "no reply")).toMatch(/at least 20/);
    expect(redrawRequestProblem("winner_unreachable", "x".repeat(1001))).toMatch(/under 1000/);
    expect(redrawRequestProblem("winner_unreachable", "The winner has not answered for seven days.")).toBeNull();
  });

  it("needs a written note for every decision", () => {
    expect(redrawDecisionProblem("ok")).toMatch(/at least 10/);
    expect(redrawDecisionProblem("Reviewed the messages and the rules.")).toBeNull();
  });
});
