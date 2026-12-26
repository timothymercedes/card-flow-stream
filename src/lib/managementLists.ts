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

/** Fill one bounded numbered page despite a lower API cap; the total always comes from the matching count. */
export async function readCountedPage<T>(make: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown; count: number | null }>, offset: number, size: number) {
  const rows: T[] = [];
  let total: number | null = null;
  while (rows.length < size) {
    const r = await make(offset + rows.length, offset + size - 1);
    if (r.error) throw new Error('Records could not be read. Please try again.');
    if (r.count == null) throw new Error('The matching record count is unavailable.');
    total = r.count;
    const batch = r.data ?? [];
    rows.push(...batch);
    if (!batch.length || offset + rows.length >= total) break;
  }
  return { rows, total: total ?? 0 };
}

const DATE_KEYS = ['created_at', 'createdAt', 'submitted_at', 'opened_at', 'requested_at', 'updated_at', 'updatedAt', 'changed_at', 'at', 'date'] as const;
export type RecordSort = 'listed' | 'newest' | 'oldest';

/** The date field a list of records can be ordered by, or null when its rows carry no recognised date. */
export function recordDateKey(rows: readonly unknown[]): string | null {
  const first = rows.find((r) => r && typeof r === 'object') as Record<string, unknown> | undefined;
  if (!first) return null;
  return DATE_KEYS.find((k) => typeof first[k] === 'string' && Number.isFinite(Date.parse(first[k] as string))) ?? null;
}

/** Everything a staff member can read on a record, lower-cased, so one search box works on any list. */
export function recordSearchText(row: unknown, depth = 2): string {
  if (row == null) return '';
  if (typeof row === 'string' || typeof row === 'number') return String(row).toLowerCase();
  if (typeof row !== 'object' || depth < 0) return '';
  return Object.values(row as Record<string, unknown>).map((v) => recordSearchText(v, depth - 1)).filter(Boolean).join(' ');
}

/**
 * Search, order and page one already-loaded list. "listed" keeps the order the screen chose (urgent first); nothing is
 * dropped: every record stays reachable through the pages, and the total always counts the records that match.
 */
export function arrangeRecords<T>(rows: readonly T[], opts: { query?: string; sort?: RecordSort; page?: number; size?: number }) {
  const words = (opts.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  let list = words.length ? rows.filter((r) => { const text = recordSearchText(r); return words.every((w) => text.includes(w)); }) : [...rows];
  const key = opts.sort && opts.sort !== 'listed' ? recordDateKey(rows) : null;
  if (key) {
    const time = (r: T) => { const t = Date.parse(String((r as Record<string, unknown>)[key] ?? '')); return Number.isFinite(t) ? t : 0; };
    list = list.map((r, i) => [r, i] as const).sort((a, b) => (opts.sort === 'newest' ? time(b[0]) - time(a[0]) : time(a[0]) - time(b[0])) || a[1] - b[1]).map(([r]) => r);
  }
  const paged = managementPage(list, opts.page ?? 1, opts.size ?? 10);
  const from = list.length ? (paged.current - 1) * (opts.size ?? 10) + 1 : 0;
  return { ...paged, total: list.length, from, to: from ? from + paged.rows.length - 1 : 0 };
}
