import { describe, expect, it } from "vitest";
import { MGMT_DEPARTMENTS, MGMT_GROUPS, activeTool, searchTools, visibleDepartments } from "./managementCenter";

const names = (roles: string[]) => visibleDepartments(roles).map((d) => d.label);

describe("Management Center departments", () => {
  it("places every department in one of the eight main categories", () => {
    expect(MGMT_GROUPS.map((g) => g.label)).toEqual(["Overview", "Finance & Accounting", "Members & Sellers", "Commerce & Operations", "Founders & Rewards", "Team Management", "Safety & Support", "Platform Settings"]);
    const of = (g: string) => MGMT_DEPARTMENTS.filter((d) => d.group === g).map((d) => d.label);
    expect(of("overview")).toEqual(["Dashboard"]);
    expect(of("finance")).toEqual(["Finance"]);
    expect(of("members")).toEqual(["Members"]);
    expect(of("commerce")).toEqual(["Orders", "Listings", "Live Shows", "Trades"]);
    expect(of("founders")).toEqual(["Founder Program", "Rewards & Promotions"]);
    expect(of("team")).toEqual(["Team", "Help & Training"]);
    expect(of("safety")).toEqual(["Reports", "Support", "Disputes", "Security"]);
    expect(of("settings")).toEqual(["Website & Launch", "Content", "Performance", "Testing & Notifications"]);
    for (const d of MGMT_DEPARTMENTS) expect(MGMT_GROUPS.some((g) => g.key === d.group)).toBe(true);
  });
  it("keeps every tool that existed before the reorganisation", () => {
    const keys = MGMT_DEPARTMENTS.flatMap((d) => d.tools.map((t) => t.key));
    for (const key of ["dashboard", "mod_reports", "reports", "evidence", "message-evidence", "support", "lookup", "mod_disputes", "disputes", "insurance-claims", "sale-evidence", "orders", "shipping-health", "bazaar-orders", "refund-repayments", "pickup-protection", "mod_users", "users", "verifications", "suspensions", "names", "seller_badges", "vip", "vehicles", "bazaar", "bazaar-suppliers", "bazaar-shopify", "giveaway-redraws", "communications", "trades", "fraud_security", "buyer_risk", "identity-audit", "recovery", "private_access", "audit", "mod_audit", "finance-overview", "finance-platform", "finance-personal", "finance-audit", "finance-sellers", "finance-streams", "finance-payouts", "finance-transactions", "finance-shipping", "withdrawal-monitor", "launch-readiness", "pb-hub-phase2", "protection-reserve", "founders", "early-members", "founder-account", "tax", "finance-refunds", "pickup-finance", "finance-integrity", "revenue", "roles", "timesheets", "owner-timesheets", "staff-activity", "my-timesheet", "boosts", "collection-wheel", "beta", "content-archive", "mod_content", "tutorials", "performance", "push-subscriptions", "test-accounts", "checkout-test", "training"]) expect(keys).toContain(key);
  });
  it("offers the website editor and the Founder tools to the Owner only", () => {
    const owner = visibleDepartments(["owner"]).flatMap((d) => d.tools.map((t) => t.key));
    for (const key of ["customize-site", "founders", "early-members", "founder-account", "launch-readiness", "pb-hub-phase2"]) {
      expect(owner).toContain(key);
      for (const role of ["admin", "moderator", "support"]) expect(visibleDepartments([role]).flatMap((d) => d.tools.map((t) => t.key))).not.toContain(key);
    }
    expect(activeTool("/customize", {})?.tool.key).toBe("customize-site");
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
    expect(names(["moderator"])).toEqual(["Dashboard", "Members", "Team", "Help & Training", "Reports", "Support"]);
    expect(visibleDepartments(["moderator"]).find((d) => d.key === "members")?.tools.map((t) => t.key)).toEqual(["verifications"]);
    expect(names(["support"])).toEqual(["Dashboard", "Team", "Help & Training", "Support"]);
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
