// Owner-only, read-only view of the Early Member Collection: who holds which number, who was left out, and the assignment history.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const db = supabaseAdmin as any;
async function isOwner(userId: string): Promise<boolean> {
  const r = await db.from("user_roles").select("role").eq("user_id", userId).eq("role", "owner");
  return !r.error && (r.data ?? []).length > 0;
}

export async function earlyMemberDirectory(actor: string) {
  if (!(await isOwner(actor))) return null;
  const members = await db.from("early_members").select("member_no,user_id,tier,registered_at,basis,assigned_at,revoked_at,revoked_reason").order("member_no", { ascending: true }).limit(1000);
  if (members.error) return { installed: false as const };
  const [settings, excluded, events] = await Promise.all([
    db.from("early_member_settings").select("assigning,opened_at").maybeSingle(),
    db.from("early_member_exclusions").select("user_id,reason,note,added_at").order("added_at", { ascending: true }).limit(1000),
    db.from("early_member_events").select("id,event,member_no,user_id,details,created_at").order("id", { ascending: false }).limit(300),
  ]);
  const ids = [...new Set([...(members.data ?? []), ...(excluded.data ?? []), ...(events.data ?? [])].map((r: any) => r.user_id).filter(Boolean))] as string[];
  const people = new Map<string, { username: string | null; full_name: string | null }>();
  for (let i = 0; i < ids.length; i += 200) { const r = await db.from("profiles").select("id,username,full_name").in("id", ids.slice(i, i + 200)); for (const p of (r.data ?? []) as any[]) people.set(p.id, p); }
  const who = (id: string | null) => ({ username: (id && people.get(id)?.username) || null, name: (id && people.get(id)?.full_name) || null });
  const rows = ((members.data ?? []) as any[]).map((m) => ({ memberNo: Number(m.member_no), tier: String(m.tier), ...who(m.user_id), registeredAt: String(m.registered_at), assignedAt: String(m.assigned_at), basis: String(m.basis), closedAt: (m.revoked_at ?? null) as string | null, closedReason: (m.revoked_reason ?? null) as string | null }));
  return { installed: true as const, open: settings.data?.assigning === true, openedAt: (settings.data?.opened_at ?? null) as string | null, assigned: rows.length, active: rows.filter((r) => !r.closedAt).length, remaining: Math.max(0, 1000 - (rows[rows.length - 1]?.memberNo ?? 0)), members: rows,
    excluded: ((excluded.data ?? []) as any[]).map((x) => ({ ...who(x.user_id), reason: String(x.reason), note: (x.note ?? null) as string | null, at: String(x.added_at) })),
    history: ((events.data ?? []) as any[]).map((e) => ({ id: Number(e.id), event: String(e.event), memberNo: e.member_no === null || e.member_no === undefined ? null : Number(e.member_no), ...who(e.user_id), details: Object.fromEntries(Object.entries((e.details ?? {}) as Record<string, unknown>).map(([k, val]) => [k, String(val ?? "")])) as Record<string, string>, at: String(e.created_at) })) };
}
