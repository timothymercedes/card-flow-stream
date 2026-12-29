import { describe, expect, it } from "vitest";
import { byUrgency, orderRequestOpen, requestUrgency } from "@/lib/orderRequests";

const NOW = Date.parse("2026-12-29T20:00:00Z");
describe("order alerts for staff", () => {
  it("counts only a member's unresolved request for staff help", () => {
    expect(orderRequestOpen({ admin_requested: true, status: "escalated", resolved_at: null })).toBe(true);
  });
  it("never counts a request the buyer and seller are still handling themselves", () => {
    expect(orderRequestOpen({ admin_requested: false, status: "pending", resolved_at: null })).toBe(false);
  });
  it("stops counting a request once it is resolved", () => {
    for (const status of ["resolved", "accepted", "declined", "cancelled"])
      expect(orderRequestOpen({ admin_requested: true, status, resolved_at: "2026-12-29T19:00:00Z" })).toBe(false);
  });
  it("puts paid orders that have waited a day first", () => {
    expect(requestUrgency({ submittedAt: "2026-12-28T10:00:00Z", paid: true }, NOW)).toBe("urgent");
    expect(requestUrgency({ submittedAt: "2026-12-29T19:00:00Z", paid: true }, NOW)).toBe("high");
    expect(requestUrgency({ submittedAt: "2026-12-28T10:00:00Z", paid: false }, NOW)).toBe("high");
    expect(requestUrgency({ submittedAt: "2026-12-29T19:00:00Z", paid: false }, NOW)).toBe("normal");
    const rows = [{ id: "n", urgency: "normal" as const, submittedAt: "2026-12-01T00:00:00Z" }, { id: "u2", urgency: "urgent" as const, submittedAt: "2026-12-28T00:00:00Z" }, { id: "u1", urgency: "urgent" as const, submittedAt: "2026-12-27T00:00:00Z" }];
    expect(byUrgency(rows).map((r) => r.id)).toEqual(["u1", "u2", "n"]);
  });
});
