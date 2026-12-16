// Turns a stored Founder report into a real file in the browser: PDF, Excel workbook or CSV. Loaded only when the Owner exports.
// Every file carries the report number, the as-of time, the date range, the confidentiality line and the data fingerprint.
import type { FounderReport } from "./founderProgram.server";
import type { Row } from "write-excel-file/browser";
import logo from "@/assets/branding/pullbid-official-logo.png.asset.json";

const stamp = (r: FounderReport) => `Report FR-${String(r.number).padStart(6, "0")}`;
const asOf = (s: string) => `${s.slice(0, 19).replace("T", " ")} UTC`;
export const founderReportFileName = (r: FounderReport) => `pullbid-founder-${r.dataset.kind.replace(/_/g, "-")}-FR-${String(r.number).padStart(6, "0")}.${r.format}`;

async function logoDataUrl(): Promise<string | null> {
  try {
    const res = await fetch((logo as { url: string }).url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => { const fr = new FileReader(); fr.onload = () => resolve(String(fr.result)); fr.onerror = () => resolve(null); fr.readAsDataURL(blob); });
  } catch { return null; }
}
const csvCell = (v: string | number | null) => { const s = v === null ? "" : String(v); return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : "") + s.replace(/"/g, '""')}"` : s; };

export function buildFounderCsv(r: FounderReport): Blob {
  const d = r.dataset, out: string[] = [];
  out.push([d.title].map(csvCell).join(","), [stamp(r), `As of ${asOf(d.asOf)}`, d.range].map(csvCell).join(","), [d.confidentiality].map(csvCell).join(","), [`Data fingerprint (SHA-256): ${r.sha256}`].map(csvCell).join(","), "");
  out.push("Summary", ...d.summary.map((row) => row.map(csvCell).join(",")), "");
  for (const s of d.sections) out.push(`${s.name} (${s.rows.length})`, s.columns.map(csvCell).join(","), ...s.rows.map((row) => row.map(csvCell).join(",")), "");
  out.push("Manifest", "Section,Rows,SHA-256", ...d.manifest.map((m) => [m.section, m.rows, m.sha256].map(csvCell).join(",")));
  return new Blob(["\ufeff" + out.join("\r\n")], { type: "text/csv;charset=utf-8" });
}

export async function buildFounderXlsx(r: FounderReport): Promise<Blob> {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const d = r.dataset, head = (v: string) => ({ value: v, fontWeight: "bold" as const, backgroundColor: "#111111", color: "#C9A227" });
  const cell = (v: string | number | null) => (typeof v === "number" ? { value: v, type: Number } : { value: v === null ? "" : String(v), type: String });
  const cover = [[{ value: d.title, fontWeight: "bold" as const }], [{ value: stamp(r) }], [{ value: `As of ${asOf(d.asOf)}` }], [{ value: `Date range: ${d.range}` }], [{ value: d.confidentiality }], [{ value: `Data fingerprint (SHA-256): ${r.sha256}` }], [],
    [head("Summary"), head("Value")], ...d.summary.map(([k, v]) => [{ value: k }, { value: v }]), [], [head("Section"), head("Rows"), head("SHA-256")], ...d.manifest.map((m) => [{ value: m.section }, { value: m.rows, type: Number }, { value: m.sha256 }])];
  const sheets = [cover, ...d.sections.map((s) => [s.columns.map(head), ...s.rows.map((row) => row.map(cell))])];
  const names = ["Report", ...d.sections.map((s) => s.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31))];
  const widths = [[{ width: 44 }, { width: 28 }, { width: 70 }], ...d.sections.map((s) => s.columns.map((c) => ({ width: Math.min(40, Math.max(12, c.length + 4)) })))];
  return writeXlsxFile(sheets.map((data, i) => ({ sheet: names[i]!, data: data as Row[], columns: widths[i], stickyRowsCount: 1 }))).toBlob();
}

export async function buildFounderPdf(r: FounderReport): Promise<Blob> {
  const [{ jsPDF }, { default: autoTable }, mark] = await Promise.all([import("jspdf"), import("jspdf-autotable"), logoDataUrl()]);
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "letter" });
  const d = r.dataset, W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const gold: [number, number, number] = [201, 162, 39], ink: [number, number, number] = [17, 17, 17];
  const header = () => {
    doc.setFillColor(...ink); doc.rect(0, 0, W, 62, "F");
    if (mark) { try { doc.addImage(mark, "PNG", 36, 10, 42, 42); } catch { /* the text header stands on its own */ } }
    doc.setTextColor(...gold); doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.text(d.title.slice(0, 90), mark ? 90 : 36, 28);
    doc.setTextColor(230, 230, 230); doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text(`${stamp(r)}  ·  As of ${asOf(d.asOf)}  ·  ${d.range}`, mark ? 90 : 36, 46);
  };
  const last = () => (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 80;
  const table = (title: string, head: string[], body: (string | number | null)[][], startY: number) => {
    doc.setTextColor(...ink); doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.text(`${title} (${body.length})`, 36, startY);
    autoTable(doc, { startY: startY + 8, theme: "grid", margin: { top: 78, bottom: 44, left: 36, right: 36 }, styles: { fontSize: head.length > 14 ? 5.5 : 7.5, cellPadding: 2.5, overflow: "linebreak" }, headStyles: { fillColor: ink, textColor: gold },
      head: [head], body: body.length ? body.map((row) => row.map((v) => (v === null ? "" : String(v)))) : [[{ content: "No records", colSpan: head.length, styles: { halign: "center", textColor: [120, 120, 120] } }]] as never, didDrawPage: header });
  };
  header();
  table("Summary", ["Item", "Value"], d.summary, 88);
  for (const s of d.sections) { const y = last() + 26; if (y > H - 120) { doc.addPage(); table(s.name, s.columns, s.rows, 88); } else table(s.name, s.columns, s.rows, y); }
  { const y = last() + 26; if (y > H - 140) { doc.addPage(); table("Manifest: fingerprint of each section", ["Section", "Rows", "SHA-256"], d.manifest.map((m) => [m.section, m.rows, m.sha256]), 88); } else table("Manifest: fingerprint of each section", ["Section", "Rows", "SHA-256"], d.manifest.map((m) => [m.section, m.rows, m.sha256]), y); }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i); doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(90, 90, 90);
    doc.text(d.confidentiality.slice(0, 150), 36, H - 26); doc.text(`Data fingerprint (SHA-256): ${r.sha256}`, 36, H - 15);
    doc.text(`Page ${i} of ${pages}`, W - 36, H - 15, { align: "right" });
  }
  return doc.output("blob");
}

export async function downloadFounderReport(r: FounderReport): Promise<void> {
  if (!r.verified) throw new Error("The stored report fingerprint does not match. Download refused.");
  const blob = r.format === "pdf" ? await buildFounderPdf(r) : r.format === "xlsx" ? await buildFounderXlsx(r) : buildFounderCsv(r);
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = founderReportFileName(r); document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
