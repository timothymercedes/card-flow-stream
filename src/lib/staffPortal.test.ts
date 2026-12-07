import { describe, expect, it } from "vitest";
import { canOpenStaffTab, defaultStaffTab, staffTier } from "./staffPortal";

describe("staff portal access", () => {
  it("admins get operations but never revenue", () => {
    expect(canOpenStaffTab(["admin"], "roles")).toBe(true);
    expect(canOpenStaffTab(["admin"], "suspensions")).toBe(true);
    expect(canOpenStaffTab(["admin"], "revenue")).toBe(false);
    expect(canOpenStaffTab(["owner"], "revenue")).toBe(true);
    expect(canOpenStaffTab(["admin"], "private_access")).toBe(false);
    expect(canOpenStaffTab(["moderator"], "private_access")).toBe(false);
    expect(canOpenStaffTab(["owner"], "private_access")).toBe(true);
  });
  it("staff monitoring is owner-only", () => {
    expect(canOpenStaffTab(["owner"], "staff_activity")).toBe(true);
    for (const role of ["admin", "moderator", "support", "user"]) expect(canOpenStaffTab([role], "staff_activity")).toBe(false);
  });
  it("staff timesheets are owner-only", () => {
    expect(canOpenStaffTab(["owner"], "timesheets")).toBe(true);
    for (const role of ["admin", "moderator", "support", "user"]) expect(canOpenStaffTab([role], "timesheets")).toBe(false);
  });
  it("moderators get safety tools only", () => {
    expect(canOpenStaffTab(["moderator"], "reports")).toBe(true);
    expect(canOpenStaffTab(["moderator"], "roles")).toBe(false);
    expect(canOpenStaffTab(["moderator"], "suspensions")).toBe(false);
    expect(canOpenStaffTab(["moderator"], "audit")).toBe(false);
  });
  it("support gets the support inbox only", () => {
    expect(canOpenStaffTab(["support"], "support")).toBe(true);
    expect(canOpenStaffTab(["support"], "reports")).toBe(false);
    expect(defaultStaffTab(["support"])).toBe("support");
  });
  it("highest role wins", () => {
    expect(staffTier(["support", "admin"])).toBe("admin");
    expect(staffTier(["user"])).toBe(null);
  });
});
