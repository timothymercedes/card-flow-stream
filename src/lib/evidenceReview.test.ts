import { describe, expect, it } from "vitest";
import { evidenceReviewAllowed } from "./evidenceReview";

describe("evidence review independence", () => {
  it("refuses the uploader and allows another staff member", () => {
    expect(evidenceReviewAllowed("staff-a", "staff-a")).toBe(false);
    expect(evidenceReviewAllowed("staff-a", "staff-b")).toBe(true);
    expect(evidenceReviewAllowed(null, "staff-b")).toBe(true);
    expect(evidenceReviewAllowed("staff-a", "")).toBe(false);
  });
});
