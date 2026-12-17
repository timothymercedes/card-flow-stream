import { describe, expect, it } from "vitest";
import { collapseTaxDecisions } from "@/lib/tax/taxDecisionList";

const row = (id: number, orderRef: string | null, action = "block", code: string | null = "TX", reason = "required_not_registered", test = false) =>
  ({ id, at: `2026-12-17T10:00:0${id}Z`, code, action, reason, orderRef, test });

describe("Owner tax decision list", () => {
  it("shows a retried payment once, newest first, with its attempts", () => {
    const out = collapseTaxDecisions([row(5, "order:a"), row(4, "order:a"), row(3, "order:b"), row(2, "order:a")]);
    expect(out.map((x) => [x.id, x.attempts])).toEqual([[5, 3], [3, 1]]);
  });
  it("keeps different outcomes, states and test payments apart", () => {
    const out = collapseTaxDecisions([row(4, "order:a", "allow_untaxed"), row(3, "order:a"), row(2, "order:a", "block", "CA"), row(1, "order:a", "block", "TX", "required_not_registered", true)]);
    expect(out).toHaveLength(4);
  });
  it("never merges lines without an order reference", () => {
    expect(collapseTaxDecisions([row(2, null), row(1, null)])).toHaveLength(2);
  });
});
