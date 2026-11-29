import { describe, expect, it } from "vitest";
import {
  buildEvidencePath,
  isDisputeClosedForParties,
  isMissingRpc,
  PARTICIPANT_DISPUTE_LIST_PROJECTION,
  PARTICIPANT_DISPUTE_THREAD_PROJECTION,
  planLifecycleTransition,
} from "./disputeWorkflow";

describe("dispute lifecycle routing", () => {
  it("review stages never record a decision or close", () => {
    expect(planLifecycleTransition("under_review", false)).toEqual({ kind: "stage", stage: "under_review" });
    expect(planLifecycleTransition("escalated", true)).toEqual({ kind: "stage", stage: "escalated" });
  });
  it("resolutions go through the initial decision first", () => {
    expect(planLifecycleTransition("resolved_refund", false)).toEqual({ kind: "decision", outcome: "buyer_favored", stage: "resolved_refund" });
    expect(planLifecycleTransition("resolved_partial", false)).toMatchObject({ outcome: "split" });
    expect(planLifecycleTransition("rejected", false)).toMatchObject({ outcome: "seller_favored" });
  });
  it("after a decision a resolution is only a label", () => {
    expect(planLifecycleTransition("resolved_refund", true)).toEqual({ kind: "stage", stage: "resolved_refund" });
  });
  it("closing uses formal closure and opened is refused", () => {
    expect(planLifecycleTransition("closed", true)).toEqual({ kind: "close" });
    expect(planLifecycleTransition("opened", false).kind).toBe("unsupported");
  });
});

describe("dispute party helpers", () => {
  it("treats legacy resolved/rejected and V7 closed as closed", () => {
    for (const s of ["closed", "dismissed", "resolved", "rejected"]) expect(isDisputeClosedForParties(s)).toBe(true);
    for (const s of ["open", "under_review", "reopened", "investigating"]) expect(isDisputeClosedForParties(s)).toBe(false);
  });
  it("scopes evidence paths to caller and dispute and strips traversal", () => {
    const p = buildEvidencePath("u1", "d1", "../../etc/pass wd.jpg", 5);
    expect(p.startsWith("u1/d1/5-")).toBe(true);
    expect(p.split("/")).toHaveLength(3);
    expect(p).not.toContain("..");
  });
  it("detects a missing workflow function only", () => {
    expect(isMissingRpc({ code: "PGRST202" })).toBe(true);
    expect(isMissingRpc({ code: "42501", message: "permission denied" })).toBe(false);
  });
});

describe("participant dispute privacy projections", () => {
  it("list query returns only the six buyer/seller summary fields", () => {
    expect(PARTICIPANT_DISPUTE_LIST_PROJECTION.split(",")).toEqual([
      "id", "reason", "status", "description", "resolution_note", "created_at",
    ]);
  });

  it("thread query returns only fields used by the party UI", () => {
    expect(PARTICIPANT_DISPUTE_THREAD_PROJECTION.split(",")).toEqual([
      "status", "messages", "evidence_urls", "reporter_id", "reported_user_id", "buyer_id", "seller_id",
    ]);
  });

  it("neither participant query can return staff notes or reconciliation metadata", () => {
    const projections = [PARTICIPANT_DISPUTE_LIST_PROJECTION, PARTICIPANT_DISPUTE_THREAD_PROJECTION];
    for (const projection of projections) {
      expect(projection).not.toBe("*");
      for (const privateField of [
        "reconciliation_notes", "reconciled_at", "internal_notes", "resolved_by",
        "escalated_by", "stripe_status", "stripe_last_event_id", "stripe_last_event_at",
      ]) {
        expect(projection.split(",")).not.toContain(privateField);
      }
    }
  });
});
