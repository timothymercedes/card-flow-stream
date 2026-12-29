import { describe, expect, it } from "vitest";
import { byUrgency, exceptionUrgency, orderRequestOpen, requestUrgency, sourceMissing } from "@/lib/orderRequests";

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
  it("ranks an overdue shipment by how far past its own ship-by time it is", () => {
    const at = (dueAt: string) => exceptionUrgency({ kind: "overdue_shipment", dueAt, openedAt: dueAt }, NOW);
    expect(at("2026-12-29T18:00:00Z")).toBe("normal");
    expect(at("2026-12-28T19:00:00Z")).toBe("high");
    expect(at("2026-12-26T19:00:00Z")).toBe("urgent");
  });
  it("treats a buyer waiting for a refund as high, urgent after a day", () => {
    expect(exceptionUrgency({ kind: "cancelled_refund_due", dueAt: "2026-12-01T00:00:00Z", openedAt: "2026-12-29T19:00:00Z" }, NOW)).toBe("high");
    expect(exceptionUrgency({ kind: "cancelled_refund_due", dueAt: "2026-12-01T00:00:00Z", openedAt: "2026-12-28T19:00:00Z" }, NOW)).toBe("urgent");
  });
  it("tells a queue that is not installed yet apart from one that failed to load", () => {
    expect(sourceMissing({ status: 404, error: { } })).toBe(true);
    expect(sourceMissing({ error: { code: "PGRST205" } })).toBe(true);
    expect(sourceMissing({ status: 500, error: { code: "57014" } })).toBe(false);
    expect(sourceMissing({ status: 200, error: null })).toBe(false);
  });
});
