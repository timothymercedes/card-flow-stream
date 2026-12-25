// Quick Access shortcuts, recently visited tools and recent searches of the Management Center (pure, client-safe).
// They are personal conveniences kept on the staff member's device and with their own account, so they follow them to
// every device; they never grant access: a shortcut to a tool the role is not offered is simply not shown.
export const MAX_PINS = 12, MAX_RECENT_TOOLS = 8, MAX_RECENT_SEARCHES = 8;
export type MgmtShortcuts = { pins: string[]; recent: string[]; searches: string[] };
export const EMPTY_SHORTCUTS: MgmtShortcuts = { pins: [], recent: [], searches: [] };
export const shortcutsKey = (userId: string) => `pb.mgmt-shortcuts.v1.${userId}`;

const keys = (v: unknown, max: number, pattern: RegExp): string[] => {
  const out: string[] = [];
  for (const x of Array.isArray(v) ? v : []) { const k = typeof x === "string" ? x.trim() : ""; if (k && k.length <= 80 && pattern.test(k) && !out.includes(k)) out.push(k); if (out.length >= max) break; }
  return out;
};
export function normalizeShortcuts(raw: unknown): MgmtShortcuts {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return { pins: keys(r["pins"], MAX_PINS, /^[a-z0-9_-]+$/), recent: keys(r["recent"], MAX_RECENT_TOOLS, /^[a-z0-9_-]+$/), searches: keys(r["searches"], MAX_RECENT_SEARCHES, /^[^\u0000-\u001f]+$/) };
}
export function togglePin(s: MgmtShortcuts, tool: string): MgmtShortcuts {
  return { ...s, pins: s.pins.includes(tool) ? s.pins.filter((k) => k !== tool) : [...s.pins, tool].slice(-MAX_PINS) };
}
export function movePin(s: MgmtShortcuts, tool: string, by: -1 | 1): MgmtShortcuts {
  const i = s.pins.indexOf(tool), j = i + by;
  if (i < 0 || j < 0 || j >= s.pins.length) return s;
  const pins = [...s.pins]; [pins[i], pins[j]] = [pins[j]!, pins[i]!];
  return { ...s, pins };
}
/** The newest visit goes first; a tool appears once. */
export const visitTool = (s: MgmtShortcuts, tool: string): MgmtShortcuts => (s.recent[0] === tool ? s : { ...s, recent: [tool, ...s.recent.filter((k) => k !== tool)].slice(0, MAX_RECENT_TOOLS) });
export function rememberSearch(s: MgmtShortcuts, words: string): MgmtShortcuts {
  const w = cleanSearch(words);
  return w.length < 2 ? s : { ...s, searches: [w, ...s.searches.filter((k) => k.toLowerCase() !== w.toLowerCase())].slice(0, MAX_RECENT_SEARCHES) };
}

/** What was typed, without accidental spaces around it or doubled inside it. */
export const cleanSearch = (raw: string) => raw.replace(/\s+/g, " ").trim().slice(0, 100);
export type SearchShape = { text: string; uuid: string | null; email: string | null; order: string | null; handle: string | null };
/** A payment provider reference (payment, charge, transfer, bank payout or refund), or null. Owner-only searches use it. */
export const paymentReference = (raw: string): string | null => { const t = cleanSearch(raw); return /^(pi|ch|py|tr|po|re)_[A-Za-z0-9]{8,80}$/.test(t) ? t : null; };
/** A reference shown in results with its middle hidden, so a result list never displays a whole provider reference. */
export const maskReference = (ref: string) => (ref.length <= 12 ? ref : `${ref.slice(0, 6)}…${ref.slice(-4)}`);
/** Recognises what a search looks like, so one box can find a member, an order, a tracking number or a reference. */
export function searchShape(raw: string): SearchShape {
  const text = cleanSearch(raw);
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(text) ? text.toLowerCase() : null;
  const email = !uuid && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text) ? text.toLowerCase() : null;
  const compact = text.toUpperCase().replace(/[^A-Z0-9-]/g, "");
  const order = !uuid && !email && (/^(PB|BZR)-?\d{2,}$/.test(compact) || /^BZ-?[0-9A-F]{6,12}$/.test(compact) || /^\d{4,12}$/.test(compact)) ? compact : null;
  const handle = !uuid && !email ? text.replace(/^@+/, "").replace(/[^\p{L}\p{N} _.\-]/gu, "").trim() || null : null;
  return { text, uuid, email, order, handle };
}

/** One record found by the Management Center search, with the place it opens. */
export type MgmtHit = {
  kind: "member" | "order" | "transaction" | "withdrawal" | "ticket" | "report" | "listing" | "show" | "founder";
  id: string; title: string; detail: string;
  /** Where the record opens. */
  to: string; search?: Record<string, string>; params?: Record<string, string>;
  username?: string; staffRole?: string; restricted?: boolean; seller?: boolean;
};
