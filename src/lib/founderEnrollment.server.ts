// Server-only: Founder applications, invitations, Owner decisions and Owner management of a founder. Every record is unreachable
// from browsers. Owner steps recheck the Owner role here and again inside the database; staff roles other than Owner get nothing,
// including staff who are Founders themselves. Nothing here touches the ledger or switches any money feature.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { personIdentity } from "./accountSecurity.server";
import { budgetPosition, enrollMessage, founderTotals, placesLeft, founderAgreementMatches, type ApplicationStatus } from "./founderEnrollment";
import { founderMonth } from "./foundingMember";

const db = supabaseAdmin as any;
const MISSING = new Set(["PGRST202", "PGRST205", "42P01", "42883", "42703"]);
const n = (v: unknown) => Number(v ?? 0) || 0;
const SELF = "Nobody decides or manages their own Founder record.";
const NOT_INSTALLED = "Founder enrollment is not installed here yet.";

async function requireOwner(actor: string) {
  const r = await db.from("user_roles").select("role").eq("user_id", actor).eq("role", "owner");
  if (r.error || (r.data ?? []).length === 0) throw new Error("Owner access required.");
}
type Out = { ok: true; data: Record<string, unknown> } | { ok: false; reason: string; message: string };
async function call(fn: string, args: Record<string, unknown>): Promise<Out> {
  const r = await db.rpc(fn, args);
  if (r.error) {
    if (MISSING.has(r.error.code ?? "")) return { ok: false, reason: "not_installed", message: NOT_INSTALLED };
    if (String(r.error.message ?? "").includes("forbidden")) throw new Error("Owner access required.");
    throw new Error("That could not be completed. Please try again.");
  }
  const out = (r.data ?? {}) as Record<string, unknown>;
  return out["ok"] === true ? { ok: true, data: out } : { ok: false, reason: String(out["reason"]), message: enrollMessage(String(out["reason"])) };
}

// ---------------------------------------------------------------- member
/** The member's newest application or invitation, in their own words only: status and dates. Never the Owner's private reason for a rejection. */
export async function myApplication(userId: string) {
  const r = await db.from("founder_applications").select("id,kind,status,classification,submitted_at,decided_at").eq("user_id", userId).order("submitted_at", { ascending: false }).limit(1);
  if (r.error) throw new Error("Your Founder application could not be read. Please retry.");
  const a = ((r.data ?? []) as any[])[0];
  return a ? { kind: String(a.kind) as "application" | "invitation", status: String(a.status) as ApplicationStatus, legendary: a.classification === "legendary", submittedAt: String(a.submitted_at), decidedAt: a.decided_at ?? null } : null;
}
export async function applyFounder(userId: string, message: string, agreementVersion: number | null, evidence: Record<string, unknown>) {
  if (!await agreementCurrent(agreementVersion)) return { ok: false as const, reason: "agreement_required", message: enrollMessage("agreement_required") };
  const id = await personIdentity(userId);
  const r = await call("founder_apply", { _user: userId, _keys: id.keys, _linked: id.linked, _message: message, _agreement_version: agreementVersion, _evidence: evidence });
  return r.ok ? { ok: true as const, status: String(r.data["status"]) as ApplicationStatus } : r;
}
export async function answerInvite(userId: string, accept: boolean, agreementVersion: number | null, evidence: Record<string, unknown>) {
  if (accept && !await agreementCurrent(agreementVersion)) return { ok: false as const, reason: "agreement_required", message: enrollMessage("agreement_required") };
  const id = await personIdentity(userId);
  const r = await call("founder_answer_invite", { _user: userId, _keys: id.keys, _linked: id.linked, _accept: accept, _agreement_version: agreementVersion, _evidence: evidence });
  return r.ok ? { ok: true as const, declined: r.data["declined"] === true, number: n(r.data["founder_no"]) } : r;
}
async function agreementCurrent(version: number | null): Promise<boolean> {
  const r = await db.from("founder_agreement_versions").select("version").lte("effective_at", new Date().toISOString()).order("version", { ascending: false }).limit(1);
  if (r.error) throw new Error("The Founder agreement could not be read. Please retry.");
  return founderAgreementMatches(r.data?.[0]?.version ?? null, version);
}
export async function withdrawApplication(userId: string) {
  const r = await call("founder_withdraw_application", { _user: userId });
  return r.ok ? { ok: true as const } : r;
}

// ---------------------------------------------------------------- Owner
export type EnrollmentFilter = { status: string; q: string; page: number };
/** Totals, the application queue, the enrollment limit and this month's budget position. */
export async function ownerEnrollment(actor: string, f: EnrollmentFilter) {
  await requireOwner(actor);
  const s = await db.from("founder_program_settings").select("enrollment_open,enrollment_limit,monthly_budget_cents,monthly_cap_cents").maybeSingle();
  if (s.error) return { installed: false as const };
  const month = `${founderMonth(new Date())}-01`;
  const [founders, apps, ledger] = await Promise.all([
    db.from("founders").select("user_id,financial_status,owner_suspended_at,removed_at,classification").limit(20000),
    db.from("founder_applications").select("id,user_id,kind,status,classification,monthly_cap_cents,message,username_at_apply,flags,submitted_at,decided_at,decision_reason").order("submitted_at", { ascending: false }).limit(2000),
    db.from("founder_ledger").select("kind,amount_cents").eq("account", "founder").eq("month", month).in("kind", ["accrual", "reversal"]).limit(20000),
  ]);
  if (founders.error || apps.error) return { installed: false as const };
  const rows = (apps.data ?? []) as any[], list = (founders.data ?? []) as any[];
  const ids = [...new Set(rows.map((a) => a.user_id))].slice(0, 2000);
  const names = new Map<string, any>();
  for (let i = 0; i < ids.length; i += 200) { const p = await db.from("profiles").select("id,username,full_name,created_at").in("id", ids.slice(i, i + 200)); for (const x of (p.data ?? []) as any[]) names.set(x.id, x); }
  const byStatus: Record<string, number> = {};
  for (const a of rows) byStatus[a.status] = (byStatus[a.status] ?? 0) + 1;
  const q = f.q.trim().toLowerCase().replace(/^@/, "");
  const hit = rows.filter((a) => (!f.status || a.status === f.status) && (!q || [names.get(a.user_id)?.username, names.get(a.user_id)?.full_name, a.username_at_apply, a.user_id].some((v) => String(v ?? "").toLowerCase().includes(q))));
  const size = 25, page = Math.max(0, f.page);
  const earned = ((ledger.data ?? []) as any[]).reduce((t, l) => t + (l.kind === "accrual" ? n(l.amount_cents) : -n(l.amount_cents)), 0);
  const totals = founderTotals(list.map((x) => ({ status: String(x.financial_status), ownerSuspended: !!x.owner_suspended_at, removed: !!x.removed_at })));
  const limit = s.data?.enrollment_limit === null || s.data?.enrollment_limit === undefined ? null : n(s.data.enrollment_limit);
  return {
    installed: true as const, open: s.data?.enrollment_open === true, limit, placesLeft: placesLeft(limit, totals.total - totals.removed), programCapCents: n(s.data?.monthly_cap_cents),
    totals, legendary: list.filter((x) => x.classification === "legendary" && !x.removed_at).length, byStatus, month: month.slice(0, 7),
    budget: budgetPosition(s.data?.monthly_budget_cents === null || s.data?.monthly_budget_cents === undefined ? null : n(s.data.monthly_budget_cents), earned),
    count: hit.length, page, pages: Math.max(1, Math.ceil(hit.length / size)),
    applications: hit.slice(page * size, page * size + size).map((a) => ({ id: String(a.id), userId: String(a.user_id), kind: String(a.kind), status: String(a.status) as ApplicationStatus, legendary: a.classification === "legendary", capCents: a.monthly_cap_cents === null ? null : n(a.monthly_cap_cents),
      message: a.message ?? null, username: names.get(a.user_id)?.username ?? a.username_at_apply ?? null, name: names.get(a.user_id)?.full_name ?? null, memberSince: names.get(a.user_id)?.created_at ?? null,
      phoneVerified: a.flags?.phone_verified === true, staff: a.flags?.staff === true, submittedAt: String(a.submitted_at), decidedAt: a.decided_at ?? null, reason: a.decision_reason ?? null })),
  };
}
export async function ownerDecideApplication(actor: string, o: { applicationId: string; decision: "approve" | "reject" | "waitlist"; reason: string; legendary: boolean; capCents: number | null }) {
  await requireOwner(actor);
  const a = await db.from("founder_applications").select("user_id").eq("id", o.applicationId).maybeSingle();
  if (a.data?.user_id === actor) throw new Error(SELF);
  const r = await call("founder_decide_application", { _actor: actor, _application: o.applicationId, _decision: o.decision, _reason: o.reason, _classification: o.legendary ? "legendary" : "founder", _cap: o.capCents });
  return r.ok ? { ok: true as const, number: r.data["founder_no"] ? n(r.data["founder_no"]) : null } : r;
}
export async function ownerInvite(actor: string, o: { username: string; legendary: boolean; capCents: number | null; reason: string }) {
  await requireOwner(actor);
  const name = o.username.trim().replace(/^@/, "");
  const p = await db.from("profiles").select("id").ilike("username", name.replace(/[%_\\]/g, (c) => `\\${c}`)).limit(2);
  const rows = (p.data ?? []) as any[];
  if (rows.length !== 1) return { ok: false as const, reason: "no_account", message: `No member is named @${name}.` };
  if (rows[0].id === actor) throw new Error(SELF);
  const r = await call("founder_invite", { _actor: actor, _user: rows[0].id, _classification: o.legendary ? "legendary" : "founder", _cap: o.capCents, _reason: o.reason });
  return r.ok ? { ok: true as const } : r;
}
export type ManageAction = "set_classification" | "set_monthly_cap" | "set_agreement_note" | "suspend" | "unsuspend" | "remove" | "restore";
export async function ownerManage(actor: string, o: { founderId: string; action: ManageAction; reason: string; legendary?: boolean | undefined; capCents?: number | null | undefined; note?: string | undefined }) {
  await requireOwner(actor);
  if (o.founderId === actor) throw new Error(SELF);
  const value = o.action === "set_classification" ? { classification: o.legendary ? "legendary" : "founder" } : o.action === "set_monthly_cap" ? (o.capCents === null || o.capCents === undefined ? {} : { cents: o.capCents }) : o.action === "set_agreement_note" ? { note: o.note ?? "" } : {};
  const r = await call("founder_owner_manage", { _actor: actor, _founder: o.founderId, _action: o.action, _reason: o.reason, _value: value });
  return r.ok ? { ok: true as const } : r;
}
export async function ownerSetEnrollment(actor: string, o: { limit?: number | null | undefined; budgetCents?: number | null | undefined; reason: string }) {
  await requireOwner(actor);
  const patch: Record<string, number | null> = {};
  if (o.limit !== undefined) patch["enrollment_limit"] = o.limit;
  if (o.budgetCents !== undefined) patch["monthly_budget_cents"] = o.budgetCents;
  const r = await db.rpc("founder_set_enrollment", { _actor: actor, _patch: patch, _reason: o.reason });
  if (r.error) { if (MISSING.has(r.error.code ?? "")) return { ok: false as const, reason: "not_installed", message: NOT_INSTALLED }; throw new Error(String(r.error.message ?? "").includes("forbidden") ? "Owner access required." : "The enrollment settings could not be saved."); }
  return { ok: true as const };
}
