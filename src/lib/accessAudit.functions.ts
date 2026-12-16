import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { easternDayBounds } from "./contentArchiveAdmin";
import { filterAccessRows, fromLegacyAction, fromLegacyLog, fromSession, type AccessAuditRow } from "./accessAudit";

const PAGE = 50, SOURCE_CAP = 5000;
const filter = z.object({
  q: z.string().trim().max(120).optional(), role: z.enum(["owner", "admin", "moderator", "support"]).optional(),
  category: z.enum(["private_profile", "content_archive", "message_review", "confidential_record", "investigation"]).optional(),
  status: z.enum(["granted", "denied", "open"]).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** Owner and personal staff code, checked as the caller. Every read below also runs as the caller, under the tables' own Owner-only rules. */
async function ownerOnly(ctx: { supabase: any; userId: string }) {
  const role = await ctx.supabase.rpc("has_role", { _user_id: ctx.userId, _role: "owner" });
  if (role.error || role.data !== true) throw new Error("Access denied. Owner account required.");
  const unlocked = await ctx.supabase.rpc("staff_code_unlocked");
  if (unlocked.error || unlocked.data !== true) throw new Error("Enter your staff access code to open the Access Audit Center.");
}

/** Reads one source completely within the dates, a page at a time, newest first, up to SOURCE_CAP records. */
async function readAll(make: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: unknown }>): Promise<{ rows: any[]; capped: boolean }> {
  const rows: any[] = [];
  for (let at = 0; at < SOURCE_CAP; at += 1000) {
    const res = await make(at, at + 999);
    if (res.error) throw new Error("The access records could not be read.");
    const got = res.data ?? [];
    rows.push(...got);
    if (got.length < 1000) return { rows, capped: false };
  }
  return { rows, capped: true };
}

async function loadRows(ctx: { supabase: any; userId: string }, f: z.infer<typeof filter>): Promise<{ rows: AccessAuditRow[]; capped: boolean }> {
  const db = ctx.supabase;
  const since = f.from ? easternDayBounds(f.from, false) : null, until = f.to ? easternDayBounds(f.to, true) : null;
  const dated = (q: any, col: string) => { if (since) q = q.gte(col, since); if (until) q = q.lt(col, until); return q; };
  const [sessions, legacy, actions] = await Promise.all([
    readAll((a, b) => dated(db.from("staff_access_sessions").select("id,staff_id,staff_username,staff_role,category,target_user_id,target_username,target_ref,reason,outcome,deny_reason,granted_at,last_activity_at,ended_at,end_reason"), "granted_at").order("granted_at", { ascending: false }).order("id", { ascending: false }).range(a, b)),
    // Earlier records written before sessions existed (a record that has a session is shown once, as its session).
    readAll((a, b) => dated(db.from("staff_private_access_log").select("id,staff_id,staff_username,staff_role,target_user_id,target_username,page,reason,created_at").is("session_id", null), "created_at").order("created_at", { ascending: false }).order("id", { ascending: false }).range(a, b)),
    readAll((a, b) => dated(db.from("admin_action_log").select("id,admin_id,action,reason,subject_user_id,after_state,created_at").in("action", ["content_archive.viewed", "view_user_activity"]), "created_at").order("created_at", { ascending: false }).order("id", { ascending: false }).range(a, b)),
  ]);
  // Folder views made inside a session belong to that session's activity, not to the list.
  const loose = actions.rows.filter((r) => !(r.action === "content_archive.viewed" && r.after_state && typeof r.after_state === "object" && (r.after_state as Record<string, unknown>)["session"]));
  const people = [...new Set(loose.flatMap((r) => [r.admin_id, r.subject_user_id]).filter(Boolean))] as string[];
  const names = new Map<string, { username: string | null; role: string | null }>();
  for (let i = 0; i < people.length; i += 200) {
    const part = people.slice(i, i + 200);
    const [profiles, roles] = await Promise.all([db.from("profiles").select("id,username").in("id", part), db.from("user_roles").select("user_id,role").in("user_id", part)]);
    const order = ["owner", "admin", "moderator", "support"];
    for (const p of (profiles.data ?? []) as any[]) names.set(p.id, { username: p.username ?? null, role: null });
    for (const r of ((roles.data ?? []) as any[]).filter((x) => order.includes(x.role)).sort((x, y) => order.indexOf(y.role) - order.indexOf(x.role))) names.set(r.user_id, { username: names.get(r.user_id)?.username ?? null, role: r.role });
  }
  const all = [...sessions.rows.map(fromSession), ...legacy.rows.map(fromLegacyLog), ...loose.map((r) => fromLegacyAction(r, names))];
  // Dates were already applied in the database; the remaining filters run over the combined list.
  return { rows: filterAccessRows(all, { ...(f.q ? { q: f.q } : {}), ...(f.role ? { role: f.role } : {}), ...(f.category ? { category: f.category } : {}), ...(f.status ? { status: f.status } : {}) }, Date.now()), capped: sessions.capped || legacy.capped || actions.capped };
}

/** One page of the Owner's access history, with totals for the whole filtered result. */
export const readAccessAudit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => filter.extend({ page: z.number().int().min(0).max(100_000).default(0) }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    await ownerOnly(context as any);
    const { page, ...f } = data;
    const { rows, capped } = await loadRows(context as any, f);
    const now = Date.now();
    // The Owner's own look is recorded as well (written by the server after the Owner check above; browsers cannot write this log).
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await (supabaseAdmin as any).from("admin_action_log").insert({ admin_id: (context as any).userId, action: "access_audit.viewed", target_table: "staff_access_sessions", reason: "Owner opened the Access Audit Center", after_state: { ...f, page } });
    return { rows: rows.slice(page * PAGE, page * PAGE + PAGE), total: rows.length, granted: rows.filter((r) => r.outcome === "granted").length, denied: rows.filter((r) => r.outcome === "denied").length, pageSize: PAGE, capped, asOf: new Date(now).toISOString() };
  });

/** Everything matching the filters, for the PDF and CSV reports. The export itself is recorded. */
export const exportAccessAudit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => filter.extend({ format: z.enum(["pdf", "csv"]) }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    await ownerOnly(context as any);
    const { format, ...f } = data;
    const { rows, capped } = await loadRows(context as any, f);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const log = await (supabaseAdmin as any).from("admin_action_log").insert({ admin_id: (context as any).userId, action: "access_audit.exported", target_table: "staff_access_sessions", reason: `Owner exported the access audit (${format.toUpperCase()})`, after_state: { ...f, format, records: rows.length } });
    if (log.error) throw new Error("The export could not be recorded, so no report was created.");
    return { rows, capped, generatedAt: new Date().toISOString(), filters: f };
  });

/** What the staff member did while one access was open: their recorded actions between the grant and the end. */
export const readAccessActions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await ownerOnly(context as any);
    const db = (context as any).supabase;
    const s = await db.from("staff_access_sessions").select("staff_id,granted_at,last_activity_at,ended_at,outcome").eq("id", data.id).maybeSingle();
    if (s.error || !s.data || s.data.outcome !== "granted") return { actions: [] as { id: string; action: string; about: string | null; reason: string | null; at: string }[] };
    const end = s.data.ended_at ?? new Date(Date.parse(s.data.last_activity_at) + 30 * 60_000).toISOString();
    const res = await db.from("admin_action_log").select("id,action,target_table,reason,after_state,created_at").eq("admin_id", s.data.staff_id).gte("created_at", s.data.granted_at).lte("created_at", end).order("created_at", { ascending: true }).limit(200);
    if (res.error) throw new Error("The recorded actions could not be read.");
    return { actions: ((res.data ?? []) as any[]).map((a) => ({ id: a.id as string, action: String(a.action), about: a.action === "content_archive.viewed" && a.after_state?.folder ? `folder: ${String(a.after_state.folder).replace(/_/g, " ")}` : (a.target_table as string | null), reason: a.reason as string | null, at: a.created_at as string })) };
  });
