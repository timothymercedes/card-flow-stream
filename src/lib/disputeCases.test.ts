import { describe, expect, it } from "vitest";
import { disputeActionProblem, disputeNumber, type DisputeCase } from "./disputeCases";

const dispute: DisputeCase = { id: "cccccccc-0000-4000-8000-000000000003", reporter_id: "buyer", reported_user_id: "seller", buyer_id: "buyer", seller_id: "seller", lifecycle_status: "under_review" };
describe("dispute cases for staff", () => {
  it("keeps the buyer and the seller out of deciding their own dispute, whatever their staff role", () => {
    expect(disputeActionProblem("buyer", dispute, "resolved_refund", "Refund is clearly owed here")).toMatch(/part of this dispute/);
    expect(disputeActionProblem("seller", dispute, "rejected", "The claim has no support at all")).toMatch(/part of this dispute/);
  });
  it("needs a written reason for every deciding step", () => {
    for (const next of ["escalated", "resolved_refund", "resolved_rebook", "resolved_partial", "rejected", "closed"]) expect(disputeActionProblem("staff", dispute, next, "too short")).toMatch(/Write the reason/);
    expect(disputeActionProblem("staff", dispute, "resolved_refund", "Tracking shows it never arrived.")).toBeNull();
    expect(disputeActionProblem("staff", { ...dispute, lifecycle_status: "opened" }, "under_review")).toBeNull();
  });
  it("never decides a closed dispute again", () => {
    expect(disputeActionProblem("staff", { ...dispute, lifecycle_status: "closed" }, "resolved_refund", "Trying to decide it again")).toMatch(/closed/);
    expect(disputeActionProblem("staff", { ...dispute, closed_at: "2026-12-01T00:00:00Z" }, "rejected", "Trying to decide it again")).toMatch(/closed/);
    expect(disputeActionProblem("staff", dispute, "under_review")).toMatch(/already in that state/);
  });
  it("gives each dispute a short case number", () => { expect(disputeNumber(dispute.id)).toBe("D-CCCCCCCC"); });
});
