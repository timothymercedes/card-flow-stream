import { describe, expect, it } from "vitest";
import { MGMT_DEPARTMENTS, activeTool, searchTools, visibleDepartments } from "./managementCenter";

const names = (roles: string[]) => visibleDepartments(roles).map((d) => d.label);

describe("Management Center departments", () => {
  it("has the seventeen departments in the Owner's three groups", () => {
    expect(MGMT_DEPARTMENTS.filter((d) => d.group === "daily").map((d) => d.label)).toEqual(["Dashboard", "Reports", "Support", "Disputes", "Orders"]);
    expect(MGMT_DEPARTMENTS.filter((d) => d.group === "platform").map((d) => d.label)).toEqual(["Members", "Listings", "Live Shows", "Trades", "Security"]);
    expect(MGMT_DEPARTMENTS.filter((d) => d.group === "business").map((d) => d.label)).toEqual(["Finance", "Team", "Promotions", "Content", "Performance", "Settings", "Help & Training"]);
  });
  it("offers Finance to the Owner only", () => {
    expect(names(["owner"])).toContain("Finance");
    for (const role of ["admin", "moderator", "support"]) expect(names([role])).not.toContain("Finance");
  });
  it("keeps Owner-only records out of an Administrator's menu", () => {
    const admin = visibleDepartments(["admin"]).flatMap((d) => d.tools.map((t) => t.key));
    for (const key of ["revenue", "private_access", "timesheets", "owner-timesheets", "staff-activity", "tax", "protection-reserve"]) expect(admin).not.toContain(key);
    expect(admin).toContain("my-timesheet");
  });
  it("offers a Moderator and Support only their own work", () => {
    expect(names(["moderator"])).toEqual(["Dashboard", "Reports", "Support", "Members", "Team", "Help & Training"]);
    expect(visibleDepartments(["moderator"]).find((d) => d.key === "members")?.tools.map((t) => t.key)).toEqual(["verifications"]);
    expect(names(["support"])).toEqual(["Dashboard", "Support", "Team", "Help & Training"]);
    expect(visibleDepartments(["support"]).find((d) => d.key === "team")?.tools.map((t) => t.key)).toEqual(["my-timesheet"]);
  });
  it("offers nothing to a member without a staff role", () => { expect(visibleDepartments([])).toEqual([]); expect(visibleDepartments(["seller"])).toEqual([]); });
  it("every tool has exactly one place", () => {
    const keys = MGMT_DEPARTMENTS.flatMap((d) => d.tools.map((t) => t.key));
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("knows which department a page belongs to", () => {
    expect(activeTool("/admin", {})?.department.key).toBe("dashboard");
    expect(activeTool("/admin", { tab: "support" })?.tool.key).toBe("support");
    expect(activeTool("/admin/finance", { tab: "shipping" })?.tool.label).toBe("Shipping Reserve");
    expect(activeTool("/admin/finance", {})?.tool.label).toBe("Overview");
    expect(activeTool("/admin/identity/abc", {})?.tool.key).toBe("identity-audit");
    expect(activeTool("/admin/owner/timesheets", {})?.department.key).toBe("team");
  });
  it("finds tools by plain words", () => {
    expect(searchTools(visibleDepartments(["owner"]), "shipping reserve").map((r) => r.tool.label)).toContain("Shipping Reserve");
    expect(searchTools(visibleDepartments(["support"]), "shipping reserve")).toEqual([]);
  });
});
