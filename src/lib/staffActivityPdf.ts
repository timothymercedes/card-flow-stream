// Builds the staff activity PDF from the same figures the screen shows. Loaded only when a report is exported.
import { formatHM, personLabel, type DayRow, type DaySum, type Person } from "./staffTimesheet";
import { FIGURE_ROWS, REPORT_SAFEGUARD, reportFigures, sessionCsvRows } from "./staffActivityReport";
import { sumDays } from "./staffTimesheet";
import type { SessionRow } from "./staffTimesheet.functions";

export async function buildStaffActivityPdf(input: { title: string; rangeLabel: string; from: string; to: string; sum: DaySum; rows: DayRow[]; people: Person[]; sessions: SessionRow[]; lastActivity: string | null; generatedAt: Date; complete: boolean }): Promise<Blob> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "letter" });
  const gold: [number, number, number] = [201, 162, 39], ink: [number, number, number] = [17, 17, 17], width = doc.internal.pageSize.getWidth();
  const endY = () => (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120;
  doc.setFillColor(...ink); doc.rect(0, 0, width, 64, "F");
  doc.setTextColor(...gold); doc.setFont("helvetica", "bold"); doc.setFontSize(18); doc.text(`PullBid Live — ${input.title}`, 40, 30);
  doc.setTextColor(230, 230, 230); doc.setFont("helvetica", "normal"); doc.setFontSize(10);
  doc.text(`${input.rangeLabel} · Eastern Time · generated ${input.generatedAt.toISOString().slice(0, 16).replace("T", " ")} UTC${input.complete ? "" : " · some records could not be included"}`, 40, 48);
  const f = reportFigures(input.sum), figures = [...FIGURE_ROWS(f), ["Last recorded activity", input.lastActivity ? new Date(input.lastActivity).toLocaleString("en-US", { timeZone: "America/New_York" }) : "—"] as [string, string]];
  autoTable(doc, { startY: 80, theme: "grid", styles: { fontSize: 9, cellPadding: 4 }, headStyles: { fillColor: ink, textColor: gold }, columnStyles: { 1: { halign: "right" }, 3: { halign: "right" } }, head: [["Figure", "Total", "Figure", "Total"]],
    body: Array.from({ length: Math.ceil(figures.length / 2) }, (_, i) => [figures[i * 2]?.[0] ?? "", figures[i * 2]?.[1] ?? "", figures[i * 2 + 1]?.[0] ?? "", figures[i * 2 + 1]?.[1] ?? ""]) });
  doc.setTextColor(60, 60, 60); doc.setFontSize(8);
  doc.text(doc.splitTextToSize(REPORT_SAFEGUARD, width - 80), 40, endY() + 16);
  if (input.people.length > 1) {
    autoTable(doc, { startY: endY() + 44, theme: "striped", styles: { fontSize: 8, cellPadding: 3 }, headStyles: { fillColor: ink, textColor: gold },
      head: [["Staff member", "Clocked in", "Active", "Idle", "Away", "Disconnected", "Breaks", "Sessions", "Longest"]],
      body: input.people.map((p) => { const s = sumDays(input.rows, input.from, input.to, p.id), g = reportFigures(s), v = (n: number | null) => (n == null ? "—" : formatHM(n));
        return [personLabel(p), formatHM(g.clocked), v(g.active), v(g.idle), v(g.away), v(g.disconnected), formatHM(g.breaks), g.sessions == null ? "—" : String(g.sessions), v(g.longest)]; }) });
  }
  const rows = sessionCsvRows(input.sessions, input.people);
  autoTable(doc, { startY: endY() + (input.people.length > 1 ? 18 : 44), theme: "striped", styles: { fontSize: 7.5, cellPadding: 3 }, headStyles: { fillColor: ink, textColor: gold },
    head: [["Staff member", "Type", "Start", "End", "Minutes", "Activity resumed", "Shift", "Status", "Explanation"]],
    body: rows.length ? rows.map((r) => [r["Staff member"], r.Type, r["Inactivity start"], r["Inactivity end"] || "not recorded", r["Duration minutes"], r["Activity resumed"], `${String(r["Shift clock-in"]).slice(12, 17)}–${String(r["Shift clock-out"]).slice(12, 17) || "open"}`, r.Status, r.Explanation].map((c) => String(c ?? "")))
      : [["No inactivity session was recorded in this period.", "", "", "", "", "", "", "", ""]] });
  return doc.output("blob");
}
