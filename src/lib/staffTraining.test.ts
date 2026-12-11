import { describe, expect, it } from "vitest";
import { TRAINING_GUIDES, trainingFor } from "./staffTraining";

describe("staff training", () => {
  it("covers the twelve subjects the Owner listed", () => { expect(TRAINING_GUIDES).toHaveLength(12); });
  it("shows each role only its own guides", () => {
    expect(trainingFor("support").map((g) => g.key)).toEqual(["support", "escalate", "timesheets", "confidential"]);
    expect(trainingFor("moderator").map((g) => g.key)).toContain("reports");
    expect(trainingFor("moderator").map((g) => g.key)).not.toContain("disputes");
    expect(trainingFor("owner")).toHaveLength(12);
    expect(trainingFor(null)).toEqual([]);
  });
  it("searches titles and steps", () => { expect(trainingFor("owner", "clock in").map((g) => g.key)).toEqual(["timesheets"]); });
});
