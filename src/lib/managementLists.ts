/** Read complete caller-scoped lists even when the Data API caps a response below our requested page size. */
export async function readManagementRows(make: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: any; count?: number | null }>) {
  const rows: any[] = [];
  for (;;) {
    const r = await make(rows.length, rows.length + 199);
    if (r.error) return { data: null, error: r.error };
    const batch = r.data ?? [];
    rows.push(...batch);
    if (!batch.length || (r.count != null && rows.length >= r.count)) return { data: rows, error: null };
  }
}
export function managementPage<T>(rows: T[], page: number, size = 20) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(pages, Math.max(1, Math.floor(page) || 1));
  return { rows: rows.slice((current - 1) * size, current * size), current, pages };
}
/** Neutralize spreadsheet formula injection in member-written titles, names and tracking references. */
export function csvCell(v: unknown): string {
  const text = String(v ?? '');
  return `"${(/^[\s]*[=+\-@]/.test(text) ? "'" : '') + text.replaceAll('"', '""')}"`;
}
