import { describe, expect, it } from "vitest";
import { testerHiddenIds } from "./testerScope";

const testers = ["t1", "t2"];
describe("private tester isolation", () => {
  it("hides every tester from signed-out visitors", () => { expect([...testerHiddenIds(testers, null, false)]).toEqual(testers); });
  it("hides every tester from regular members", () => { expect([...testerHiddenIds(testers, "member", false)]).toEqual(testers); });
  it("lets testers see other testers", () => { expect(testerHiddenIds(testers, "t1", false).size).toBe(0); });
  it("lets staff see testers", () => { expect(testerHiddenIds(testers, "staff", true).size).toBe(0); });
});
