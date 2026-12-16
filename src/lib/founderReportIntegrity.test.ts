import { describe, it, expect } from "vitest";
import { canonicalReportJson } from "./founderReportIntegrity";
describe("Founder report integrity", () => {
  it("verifies the same complete document after JSON storage reorders keys", () => {
    expect(canonicalReportJson({ title: "Report", summary: { cents: 25, asOf: "today" }, rows: [[1, "A"]] }))
      .toBe(canonicalReportJson({ rows: [[1, "A"]], summary: { asOf: "today", cents: 25 }, title: "Report" }));
  });
  it("detects a changed summary even when the source section is unchanged", () => {
    expect(canonicalReportJson({ summary: 25, rows: [[1]] })).not.toBe(canonicalReportJson({ summary: 26, rows: [[1]] }));
  });
  it("preserves transaction order", () => {
    expect(canonicalReportJson([1, 2])).not.toBe(canonicalReportJson([2, 1]));
  });
});