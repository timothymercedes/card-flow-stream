import type { ConfirmResult, SafeExitDue, SafeExitState, SafetyCenter, SafetyIncident } from "./safeExit";

type Db = any;
const s = (v: unknown) => (v == null ? null : String(v));
/** Only P0001 messages are written for members; everything else stays in the server log. */
function message(error: { code?: string; message?: string }): string {
  if (error.code === "P0001" && error.message) { const m = error.message.trim(); return m.charAt(0).toUpperCase() + m.slice(1) + (m.endsWith(".") ? "" : "."); }
  console.error("[safe-exit]", error.code, error.message);
  return "That didn't go through. Please try again.";
}

export async function safeExitState(db: Db, userId: string, orderId: string): Promise<SafeExitState | null> {
  const { data, error } = await db.rpc("safe_exit_state", { _order: orderId, _user: userId });
  if (error || !data?.appointment) return null;
  return {
    appointmentId: String(data.appointment), startsAt: String(data.starts_at), windowOpen: data.window_open === true, status: data.status,
    attemptsLeft: Number(data.attempts_left ?? 3), meetingEndedAt: s(data.meeting_ended_at), otherCodeSet: data.other_code_set === true, otherConfirmed: data.other_confirmed === true,
  };
}
export async function codesReady(db: Db, orderId: string): Promise<boolean> {
  const { data, error } = await db.rpc("safe_exit_codes_ready", { _order: orderId });
  return !error && data === true;
}
export async function setCode(db: Db, userId: string, orderId: string, code: string) {
  const { error } = await db.rpc("safe_exit_set_code", { _order: orderId, _user: userId, _code: code });
  return error ? { ok: false as const, error: message(error) } : { ok: true as const };
}
export async function meetingEnded(db: Db, userId: string, orderId: string) {
  const { error } = await db.rpc("safe_exit_meeting_ended", { _order: orderId, _user: userId });
  return error ? { ok: false as const, error: message(error) } : { ok: true as const };
}
export async function confirmSafe(db: Db, userId: string, orderId: string, code: string): Promise<ConfirmResult> {
  const { data, error } = await db.rpc("safe_exit_confirm", { _order: orderId, _user: userId, _code: code });
  if (error) return { ok: false, error: message(error) };
  return { ok: true, confirmed: data?.confirmed === true, locked: data?.locked === true, attemptsLeft: Number(data?.attempts_left ?? 0) };
}
export async function report(db: Db, userId: string, orderId: string, kind: "unsafe" | "recovery_request", note: string | null) {
  const { error } = await db.rpc("safe_exit_report", { _order: orderId, _user: userId, _kind: kind, _note: note });
  return error ? { ok: false as const, error: message(error) } : { ok: true as const };
}
export async function dueFor(db: Db, userId: string): Promise<SafeExitDue[]> {
  const { data, error } = await db.rpc("safe_exit_due_for", { _user: userId });
  if (error) { console.error("[safe-exit] due", error.code, error.message); return []; }
  return ((data ?? []) as any[]).map((r) => ({ orderId: String(r.order_id), role: r.role, status: r.status, attemptsLeft: Number(r.attempts_left), meetingEndedAt: String(r.meeting_ended_at), title: String(r.title ?? "Pickup") }));
}

async function isStaff(db: Db, userId: string) {
  const { data } = await db.from("user_roles").select("role").eq("user_id", userId).in("role", ["owner", "admin"]);
  return !!data?.length;
}
/** Owner/Admin Safety Center. Never selects code hashes. */
export async function safetyCenter(db: Db, actorId: string): Promise<SafetyCenter> {
  if (!(await isStaff(db, actorId))) throw new Error("forbidden");
  const [inc, rows] = await Promise.all([
    db.from("pickup_safety_incidents").select("id,order_id,appointment_id,user_id,kind,status,assigned_to,note,created_at,acknowledged_at,resolved_at,resolution").order("created_at", { ascending: false }).limit(200),
    db.from("pickup_safe_exit").select("order_id,appointment_id,user_id,role,status,failed_attempts,meeting_ended_at,order_pickup_appointments(starts_at)").neq("status", "void").order("created_at", { ascending: false }).limit(300),
  ]);
  if (inc.error) throw new Error(message(inc.error));
  const incidents = (inc.data ?? []) as any[];
  const users = Array.from(new Set([...incidents.map((i) => i.user_id), ...((rows.data ?? []) as any[]).map((r) => r.user_id)]));
  const ids = incidents.map((i) => i.id);
  const [profiles, logs] = await Promise.all([
    users.length ? db.from("profiles").select("id,username,phone").in("id", users) : { data: [] },
    ids.length ? db.from("pickup_safety_incident_log").select("id,incident_id,actor,action,note,created_at").in("incident_id", ids).order("id") : { data: [] },
  ]);
  const prof = new Map<string, any>(((profiles.data ?? []) as any[]).map((p) => [String(p.id), p]));
  const emails = new Map<string, string | null>();
  await Promise.all(incidents.filter((i) => i.status !== "resolved").map(async (i) => {
    if (emails.has(i.user_id)) return;
    const u = await db.auth.admin.getUserById(i.user_id).catch(() => null);
    emails.set(i.user_id, u?.data?.user?.email ?? null);
  }));
  const name = (id: string) => (prof.get(id)?.username ? `@${prof.get(id).username}` : `Member ${id.slice(0, 8)}`);
  const roleOf = new Map<string, string>(((rows.data ?? []) as any[]).map((r) => [`${r.appointment_id}:${r.user_id}`, r.role]));
  return {
    incidents: incidents.map((i): SafetyIncident => ({
      id: String(i.id), orderId: String(i.order_id), appointmentId: String(i.appointment_id), userId: String(i.user_id), who: name(i.user_id),
      role: (roleOf.get(`${i.appointment_id}:${i.user_id}`) as any) ?? null, kind: i.kind, status: i.status, assignedTo: s(i.assigned_to), note: s(i.note),
      createdAt: String(i.created_at), acknowledgedAt: s(i.acknowledged_at), resolvedAt: s(i.resolved_at), resolution: s(i.resolution),
      contact: i.status === "resolved" ? { email: null, phone: null } : { email: emails.get(i.user_id) ?? null, phone: s(prof.get(i.user_id)?.phone) },
      log: ((logs.data ?? []) as any[]).filter((l) => l.incident_id === i.id).map((l) => ({ id: Number(l.id), actor: l.actor ? name(l.actor) : null, action: l.action, note: s(l.note), createdAt: String(l.created_at) })),
    })),
    rows: ((rows.data ?? []) as any[]).map((r) => ({ orderId: String(r.order_id), appointmentId: String(r.appointment_id), who: name(r.user_id), role: r.role, status: r.status, attemptsLeft: 3 - Number(r.failed_attempts ?? 0), meetingEndedAt: s(r.meeting_ended_at), startsAt: s(r.order_pickup_appointments?.starts_at) })),
  };
}
export async function staffAct(db: Db, actorId: string, incidentId: string, action: string, note: string | null) {
  const { error } = await db.rpc("safe_exit_staff_act", { _incident: incidentId, _actor: actorId, _action: action, _note: note });
  return error ? { ok: false as const, error: message(error) } : { ok: true as const };
}
