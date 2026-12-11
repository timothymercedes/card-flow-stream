/** Saves rows as a CSV file from a click. Text that a spreadsheet would run as a formula is neutralised. */
export function downloadCsvRows(filename: string, rows: Record<string, unknown>[]): boolean {
  if (rows.length === 0) return false;
  const cols = [...rows.reduce((s, r) => { for (const k of Object.keys(r)) s.add(k); return s; }, new Set<string>())];
  const esc = (v: unknown) => {
    if (v == null) return "";
    let s = typeof v === "object" ? JSON.stringify(v) : String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  saveBlob(filename, new Blob([[cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n")], { type: "text/csv;charset=utf-8" }));
  return true;
}
export function saveBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
