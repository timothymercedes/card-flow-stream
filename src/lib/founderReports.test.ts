import { describe, it, expect } from "vitest";
import { buildFounderCsv, downloadFounderReport } from "./founderReports";
import type { FounderReport } from "./founderProgram.server";

const report: FounderReport = {
  id: "example-report", number: 12, format: "csv", sha256: "a".repeat(64), createdAt: "2026-12-12T00:00:00Z", verified: true,
  dataset: { title: "Founder account", kind: "full_account", asOf: "2026-12-12T00:00:00Z", range: "All dates", confidentiality: "Confidential. Owner only.", filters: {},
    summary: [["Company savings", "1.00"]], sections: [{ name: "Contributions", columns: ["Source", "Cents"], rows: [["=HYPERLINK(\"untrusted\")", 100], ["A, B", 0]] }],
    manifest: [{ section: "Contributions", rows: 2, sha256: "b".repeat(64) }] },
};

describe("Founder report safeguards", () => {
  it("keeps report identity, confidentiality, actual source rows and manifest in CSV", async () => {
    const text = await buildFounderCsv(report).text();
    expect(text).toContain("Report FR-000012");
    expect(text).toContain("Confidential. Owner only.");
    expect(text).toContain('"A, B",0');
    expect(text).toContain(`Contributions,2,${"b".repeat(64)}`);
    expect(text).toContain(report.sha256);
  });
  it("does not execute member-controlled text as an Excel formula in CSV", async () => {
    expect(await buildFounderCsv(report).text()).toContain('"\'=HYPERLINK(""untrusted"")",100');
  });
  it("refuses a report whose stored fingerprint did not verify", async () => {
    await expect(downloadFounderReport({ ...report, verified: false })).rejects.toThrow("fingerprint does not match");
  });
});