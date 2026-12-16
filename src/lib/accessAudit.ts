// Owner Access Audit Center: one list built from the access records that already exist (no second log is kept).
import { STAFF_ACCESS_CATEGORY_LABEL, STAFF_ACCESS_MINUTES } from "./staffAccess";
import { easternStamp } from "./contentArchiveAdmin";

export type AccessAuditRow = {
  id: string; source: "session" | "legacy_log" | "legacy_action";
  staffId: string; staffUsername: string | null; staffRole: string;
  category: keyof typeof STAFF_ACCESS_CATEGORY_LABEL | "confidential_record";
  targetUserId: string | null; targetUsername: string | null; record: string;
  reason: string; at: string; outcome: "granted" | "denied"; denyReason: string | null;
  /** Session records only: when access stopped and why. Null while still open, and always null for earlier records. */
  lastActivityAt: string | null; endedAt: string | null; endReason: string | null;
};
export type AccessAuditFilter = { q?: string; role?: string; category?: string; status?: "granted" | "denied" | "open"; from?: string; to?: string };

type SessionRow = { id: string; staff_id: string; staff_username: string | null; staff_role: string; category: string; target_user_id: string | null; target_username: string | null; target_ref: string; reason: string; outcome: string; deny_reason: string | null; granted_at: string; last_activity_at: string; ended_at: string | null; end_reason: string | null };
type LogRow = { id: string; staff_id: string; staff_username: string | null; staff_role: string; target_user_id: string | null; target_username: string | null; page: string; reason: string; created_at: string };
type ActionRow = { id: string; admin_id: string; action: string; reason: string | null; subject_user_id: string | null; after_state: unknown; created_at: string };

export const fromSession = (r: SessionRow): AccessAuditRow => ({
  id: r.id, source: "session", staffId: r.staff_id, staffUsername: r.staff_username, staffRole: r.staff_role, category: r.category as AccessAuditRow["category"],
  targetUserId: r.target_user_id, targetUsername: r.target_username, record: r.target_ref, reason: r.reason, at: r.granted_at,
  outcome: r.outcome === "denied" ? "denied" : "granted", denyReason: r.deny_reason, lastActivityAt: r.last_activity_at, endedAt: r.ended_at, endReason: r.end_reason,
});
export const fromLegacyLog = (r: LogRow): AccessAuditRow => ({
  id: r.id, source: "legacy_log", staffId: r.staff_id, staffUsername: r.staff_username, staffRole: r.staff_role,
  category: r.page.startsWith("message-evidence") ? "message_review" : "private_profile",
  targetUserId: r.target_user_id, targetUsername: r.target_username, record: r.page, reason: r.reason, at: r.created_at,
  outcome: "granted", denyReason: null, lastActivityAt: null, endedAt: null, endReason: null,
});
export const fromLegacyAction = (r: ActionRow, names: ReadonlyMap<string, { username: string | null; role: string | null }>): AccessAuditRow => {
  const folder = r.after_state && typeof r.after_state === "object" ? String((r.after_state as Record<string, unknown>)["folder"] ?? "") : "";
  return {
    id: r.id, source: "legacy_action", staffId: r.admin_id, staffUsername: names.get(r.admin_id)?.username ?? null, staffRole: names.get(r.admin_id)?.role ?? "staff",
    category: r.action === "content_archive.viewed" ? "legacy_archive" : "confidential_record",
    targetUserId: r.subject_user_id, targetUsername: r.subject_user_id ? names.get(r.subject_user_id)?.username ?? null : null,
    record: r.action === "content_archive.viewed" ? `Content Archive${folder ? `: ${folder.replace(/_/g, " ")}` : ""}` : "Member activity history",
    reason: r.reason ?? "(no reason was required at the time)", at: r.created_at, outcome: "granted", denyReason: null, lastActivityAt: null, endedAt: null, endReason: null,
  };
};

/** When an open access closes by itself; null once it has ended or for earlier records without a session. */
export function accessExpiresAt(r: AccessAuditRow): string | null {
  if (r.source !== "session" || r.outcome !== "granted" || r.endedAt || !r.lastActivityAt) return null;
  return new Date(Date.parse(r.lastActivityAt) + STAFF_ACCESS_MINUTES * 60_000).toISOString();
}
export function accessIsOpen(r: AccessAuditRow, now: number): boolean {
  const end = accessExpiresAt(r);
  return !!end && Date.parse(end) > now;
}
/** Seconds between the grant and the end. Null when it cannot be measured: refused, still open, or an earlier record. */
export function accessDurationSeconds(r: AccessAuditRow, now: number): number | null {
  if (r.source !== "session" || r.outcome !== "granted") return null;
  const start = Date.parse(r.at);
  const end = r.endedAt ? Date.parse(r.endedAt) : accessIsOpen(r, now) ? null : r.lastActivityAt ? Date.parse(r.lastActivityAt) + STAFF_ACCESS_MINUTES * 60_000 : null;
  return end === null || !Number.isFinite(start) || !Number.isFinite(end) ? null : Math.max(0, Math.round((end - start) / 1000));
}
export function durationText(seconds: number | null): string {
  if (seconds === null) return "—";
  const m = Math.floor(seconds / 60), s = seconds % 60;
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : m ? `${m}m ${s}s` : `${s}s`;
}
export function accessStatusText(r: AccessAuditRow, now: number): string {
  if (r.outcome === "denied") return "Denied";
  if (r.source !== "session") return "Granted";
  if (accessIsOpen(r, now)) return "Granted — open now";
  const why: Record<string, string> = { expired: "expired after 30 min idle", manual: "locked by staff", signed_out: "signed out", role_removed: "role removed", replaced: "replaced by a newer access" };
  return `Granted — ended (${why[r.endReason ?? "expired"] ?? "ended"})`;
}
export const categoryLabel = (c: string) => (STAFF_ACCESS_CATEGORY_LABEL as Record<string, string>)[c] ?? c;

export function filterAccessRows(rows: readonly AccessAuditRow[], f: AccessAuditFilter, now: number): AccessAuditRow[] {
  const q = (f.q ?? "").trim().replace(/^@/, "").toLowerCase();
  return rows.filter((r) => {
    if (f.role && r.staffRole !== f.role) return false;
    if (f.category && r.category !== f.category && !(f.category === "content_archive" && r.category === "legacy_archive")) return false;
    if (f.status === "denied" && r.outcome !== "denied") return false;
    if (f.status === "granted" && r.outcome !== "granted") return false;
    if (f.status === "open" && !accessIsOpen(r, now)) return false;
    if (f.from && r.at < f.from) return false;
    if (f.to && r.at >= f.to) return false;
    if (!q) return true;
    return [r.staffUsername, r.staffId, r.targetUsername, r.targetUserId, r.record, r.reason, r.id].some((v) => (v ?? "").toLowerCase().includes(q));
  }).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1));
}

export const ACCESS_AUDIT_COLUMNS = ["Date and time (Eastern)", "Server time (UTC)", "Staff username", "Staff account ID", "Role", "Category", "Record accessed", "Member", "Submitted reason", "Result", "Refusal reason", "Authorization expiry / end (Eastern)", "Session duration", "Record ID"] as const;
export function accessAuditCells(r: AccessAuditRow, now: number): string[] {
  const end = r.endedAt ?? accessExpiresAt(r);
  return [easternStamp(r.at), r.at, r.staffUsername ? `@${r.staffUsername}` : "—", r.staffId, r.staffRole, categoryLabel(r.category), r.record, r.targetUsername ? `@${r.targetUsername}` : r.targetUserId ?? "—",
    r.reason, accessStatusText(r, now), r.denyReason ?? "", end ? easternStamp(end) : "—", durationText(accessDurationSeconds(r, now)), r.id];
}
/** CSV with every cell quoted; a cell starting with = + - @ is prefixed so a spreadsheet never runs it as a formula. */
export function accessAuditCsv(rows: readonly AccessAuditRow[], now: number): string {
  const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  return [ACCESS_AUDIT_COLUMNS.map(cell).join(","), ...rows.map((r) => accessAuditCells(r, now).map(cell).join(","))].join("\r\n") + "\r\n";
}
