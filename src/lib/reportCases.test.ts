import { describe, expect, it } from "vitest";
import { caseActionProblem, caseNumber, filterCases } from "./reportCases";

const c = { id: "ab12cd34-0000-0000-0000-000000000000", reporter_id: "rep", subject_user_id: "sub", status: "open", severity: "high", assigned_admin_id: null as string | null };
describe("report case rules", () => {
  it("a staff member who is part of the case cannot handle it", () => {
    expect(caseActionProblem("rep", c, "investigating")).toMatch(/part of this case/);
    expect(caseActionProblem("sub", c, "resolved", "long enough reason")).toMatch(/part of this case/);
  });
  it("a decided case cannot be decided again", () => {
    expect(caseActionProblem("staff", { ...c, status: "resolved" }, "dismissed", "another long reason")).toMatch(/already been decided/);
  });
  it("resolving, closing and escalating need a written reason; taking it under review does not", () => {
    for (const next of ["resolved", "dismissed", "escalated"]) expect(caseActionProblem("staff", c, next, "short")).toMatch(/reason/);
    expect(caseActionProblem("staff", c, "resolved", "Checked the listing; removed it.")).toBeNull();
    expect(caseActionProblem("staff", c, "investigating")).toBeNull();
  });
  it("filters assigned to me, unassigned and by priority", () => {
    const rows = [c, { ...c, id: "2", assigned_admin_id: "me", severity: "low" }];
    expect(filterCases(rows, "me", { assignment: "mine" }).map((r) => r.id)).toEqual(["2"]);
    expect(filterCases(rows, "me", { assignment: "unassigned" })).toHaveLength(1);
    expect(filterCases(rows, "me", { severity: "low" }).map((r) => r.id)).toEqual(["2"]);
  });
  it("gives a short case number", () => { expect(caseNumber(c.id)).toBe("R-AB12CD34"); });
});
