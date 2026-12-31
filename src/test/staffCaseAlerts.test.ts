import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { deliverStaffCaseAlerts, staffAlertTitle, type StaffCaseAlert } from "@/lib/staffCaseAlerts.server";

const row = (user: string, key: string): StaffCaseAlert => ({ user_id: user, body: `body ${key}`, link: "/admin?tab=orders&filter=requests", case_key: key });

describe("staff phone alerts for help requests and overdue shipments", () => {
  it("sends each queued alert once per staff member per case, through the system-notice sender", async () => {
    const pushed: { user: string; tag: string; title: string; url: string }[] = [];
    const out = await deliverStaffCaseAlerts({
      claim: async () => [row("owner", "cancellation:c1"), row("admin", "cancellation:c1"), row("owner", "exception:e1"), row("owner", "cancellation:c1")],
      push: async (user, p) => { pushed.push({ user, tag: p.tag, title: p.title, url: p.url }); return { sent: 1, skipped: 0 }; },
    });
    expect(out).toEqual({ claimed: 4, sent: 3, skipped: 0, failed: 0 });
    expect(pushed.map((p) => `${p.user}|${p.tag}`)).toEqual(["owner|staff:cancellation:c1", "admin|staff:cancellation:c1", "owner|staff:exception:e1"]);
    expect(pushed[0]?.url).toBe("/admin?tab=orders&filter=requests");
  });

  it("counts a person who has push off or is in quiet hours as skipped, not sent", async () => {
    const out = await deliverStaffCaseAlerts({ claim: async () => [row("owner", "return:r1")], push: async () => ({ sent: 0, skipped: 1 }) });
    expect(out).toEqual({ claimed: 1, sent: 0, skipped: 1, failed: 0 });
  });

  it("one failed delivery never stops the others, and an unreadable queue sends nothing", async () => {
    let calls = 0;
    const out = await deliverStaffCaseAlerts({
      claim: async () => [row("a", "exception:e1"), row("b", "exception:e1")],
      push: async (user) => { calls++; if (user === "a") throw new Error("provider down"); return { sent: 1, skipped: 0 }; },
    });
    expect(calls).toBe(2);
    expect(out).toEqual({ claimed: 2, sent: 1, skipped: 0, failed: 1 });
    expect(await deliverStaffCaseAlerts({ claim: async () => { throw new Error("no queue"); }, push: async () => ({ sent: 1, skipped: 0 }) })).toEqual({ claimed: 0, sent: 0, skipped: 0, failed: 0 });
  });

  it("titles say what happened", () => {
    expect(staffAlertTitle("exception:x")).toBe("Order needs staff attention");
    expect(staffAlertTitle("cancellation:x")).toBe("A member asked for help");
    expect(staffAlertTitle("return:x")).toBe("A member asked for help");
  });

  it("the database only queues alerts for genuine cases and members cannot reach the queue", () => {
    const sql = readFileSync("release-candidates/staff-case-alerts/schema.sql", "utf8");
    // Only three sources call the alert step: the overdue/refund-due sweep, a cancellation help request and a return help request.
    expect(sql.match(/PERFORM public\.staff_case_notify\(/g)?.length).toBe(3);
    expect(sql).toContain("o.shipping_due_at < now()"); // the order's own ship-by time, never days since payment
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.staff_case_push_claim(integer) FROM PUBLIC, anon, authenticated;");
    expect(sql).toContain("REVOKE ALL ON public.staff_case_notices FROM PUBLIC, anon, authenticated;");
    expect(readFileSync("drizzle/migrations/0310_staff_case_alerts.sql", "utf8").trim()).toContain(sql.trim().split("\n")[4]!);
  });

  it("the hourly run and both help-request paths deliver the alerts", () => {
    expect(readFileSync("src/routes/api/public/hooks/shipping-reminders.ts", "utf8")).toContain("deliverStaffCaseAlertsNow()");
    expect(readFileSync("src/lib/orderReturns.functions.ts", "utf8")).toContain("deliverStaffCaseAlertsNow()");
    expect(readFileSync("src/components/OrderCancellation.tsx", "utf8")).toContain("void announce()");
  });
});
