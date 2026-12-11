// Team department: the staff directory built from role rows (pure, client-safe).
import type { StaffRole } from "./staffPortal";
import { visibleDepartments } from "./managementCenter";

export const STAFF_ROLES: readonly StaffRole[] = ["owner", "admin", "moderator", "support"];
export const ROLE_NAME: Record<StaffRole, string> = { owner: "Owner", admin: "Administrator", moderator: "Moderator", support: "Support" };
/** The roles the Owner may give through Add Staff. The Owner role itself is never assignable. */
export const ASSIGNABLE_ROLES: readonly StaffRole[] = ["admin", "moderator", "support"];

export type RoleRow = { user_id: string; role: string; username?: string | null | undefined; created_at?: string | null | undefined };
export type StaffMember = { userId: string; username: string | null; roles: StaffRole[]; top: StaffRole; since: string | null; suspended: boolean };

/** One entry per person (highest role first), from the role rows; non-staff roles are ignored. */
export function staffDirectory(rows: readonly RoleRow[], suspendedIds: ReadonlySet<string> = new Set()): StaffMember[] {
  const by = new Map<string, StaffMember>();
  for (const r of rows) {
    if (!(STAFF_ROLES as readonly string[]).includes(r.role)) continue;
    const role = r.role as StaffRole, m = by.get(r.user_id);
    if (!m) by.set(r.user_id, { userId: r.user_id, username: r.username ?? null, roles: [role], top: role, since: r.created_at ?? null, suspended: suspendedIds.has(r.user_id) });
    else { m.roles.push(role); if (STAFF_ROLES.indexOf(role) < STAFF_ROLES.indexOf(m.top)) m.top = role; if (r.created_at && (!m.since || r.created_at < m.since)) m.since = r.created_at; }
  }
  return [...by.values()].sort((a, b) => STAFF_ROLES.indexOf(a.top) - STAFF_ROLES.indexOf(b.top) || (a.username ?? "").localeCompare(b.username ?? ""));
}

export function filterStaff(list: readonly StaffMember[], f: { words?: string; role?: string; status?: string }): StaffMember[] {
  const words = (f.words ?? "").trim().replace(/^@/, "").toLowerCase();
  return list.filter((m) => (!words || (m.username ?? "").toLowerCase().includes(words) || m.userId.toLowerCase().startsWith(words))
    && (!f.role || f.role === "all" || m.roles.includes(f.role as StaffRole))
    && (!f.status || f.status === "all" || (f.status === "suspended") === m.suspended));
}

/** What a role can actually open, read from the same map the menu uses, so the preview can never promise more. */
export function rolePermissions(role: StaffRole): { department: string; tools: string[] }[] {
  return visibleDepartments([role]).map((d) => ({ department: d.label, tools: d.tools.map((t) => t.label) }));
}

/** Why a role change is refused before it is sent. The database applies its own rules as well. */
export function roleChangeProblem(actor: { id: string; roles: readonly string[] }, target: { id: string; roles: readonly string[] }, role: string): string | null {
  if (!actor.roles.includes("owner")) return "Only the Owner can add, change or remove staff roles.";
  if (!(ASSIGNABLE_ROLES as readonly string[]).includes(role)) return "That role can't be assigned.";
  if (target.id === actor.id) return "You can't change your own role.";
  if (target.roles.includes("owner")) return "The Owner's role can't be changed.";
  return null;
}
