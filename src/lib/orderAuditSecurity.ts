/** Audit reads are bounded even when an owner requests an all-time view. */
export function auditRange(input: { since?: string; until?: string; sinceDays?: number }, now = Date.now()) {
  const end = input.until ? Date.parse(input.until) : now;
  const start = input.since ? Date.parse(input.since) : end - (input.sinceDays || 30) * 86400000;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end || end - start > 366 * 86400000) {
    throw new Error("Choose an audit period of at most 366 days.");
  }
  return { since: new Date(start).toISOString(), until: new Date(end).toISOString() };
}

/** Quote PostgREST values AND escape LIKE operators; '*' is PostgREST's '%' alias. */
export function orderAuditFilter(search: string) {
  const term = search.trim();
  if (!term) return null;
  if (term.includes("*") || /[\u0000-\u001f]/.test(term)) throw new Error("Invalid audit search.");
  const pattern = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
  const value = JSON.stringify(pattern);
  return `order_number.ilike.${value},title.ilike.${value}`;
}