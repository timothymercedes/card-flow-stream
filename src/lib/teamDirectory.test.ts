import { describe, expect, it } from "vitest";
import { filterStaff, roleChangeProblem, rolePermissions, staffDirectory } from "./teamDirectory";

const rows = [
  { user_id: "o", role: "owner", username: "boss", created_at: "2026-01-01" }, { user_id: "a", role: "admin", username: "amy", created_at: "2026-02-01" },
  { user_id: "a", role: "moderator", username: "amy", created_at: "2026-01-15" }, { user_id: "s", role: "support", username: "sam" }, { user_id: "x", role: "seller", username: "shop" },
];
describe("team directory", () => {
  const list = staffDirectory(rows, new Set(["s"]));
  it("lists each staff member once under their highest role and ignores non-staff roles", () => {
    expect(list.map((m) => `${m.username}:${m.top}`)).toEqual(["boss:owner", "amy:admin", "sam:support"]);
    expect(list[1]!.since).toBe("2026-01-15");
  });
  it("filters by name, role and status", () => {
    expect(filterStaff(list, { words: "@amy" }).map((m) => m.userId)).toEqual(["a"]);
    expect(filterStaff(list, { role: "moderator" }).map((m) => m.userId)).toEqual(["a"]);
    expect(filterStaff(list, { status: "suspended" }).map((m) => m.userId)).toEqual(["s"]);
  });
  it("only the Owner changes roles, never their own or another Owner's, and never to Owner", () => {
    const owner = { id: "o", roles: ["owner"] };
    expect(roleChangeProblem({ id: "a", roles: ["admin"] }, { id: "s", roles: ["support"] }, "moderator")).toMatch(/Only the Owner/);
    expect(roleChangeProblem(owner, { id: "o", roles: ["owner"] }, "admin")).toMatch(/your own/);
    expect(roleChangeProblem(owner, { id: "s", roles: [] }, "owner")).toMatch(/can't be assigned/);
    expect(roleChangeProblem(owner, { id: "s", roles: [] }, "support")).toBeNull();
  });
  it("shows a role's real permissions", () => {
    expect(rolePermissions("support").map((p) => p.department)).toEqual(["Dashboard", "Support", "Team", "Help & Training"]);
    expect(rolePermissions("admin").map((p) => p.department)).not.toContain("Finance");
  });
});
