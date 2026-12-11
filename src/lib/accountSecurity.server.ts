import { createHmac } from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { assertOwnerOrAdmin } from "./trustSafety.server";
import { isImpossibleTravel, linkScore, needsLinkReview, normalizeEmail, normalizePhone, type LinkEvidence } from "./accountRisk";
import { LOGIN_ALERT_CATEGORY, LOGIN_ALERT_LINK, LOGIN_ALERT_TYPE, isRelatedSession, isUnfamiliarDevice, loginAlertBody, shouldAnnounce } from "./loginAlert";
import { promoDisplayStatus, promoExpiresAt, promoRemainingCents, INTRO_PROMO_CAP_CENTS } from "./introPromotion";

const db = supabaseAdmin as any;

function pepper(): string {
  const p = process.env.SECURITY_SIGNAL_PEPPER || process.env.TURNSTILE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!p) throw new Error("signal_pepper_missing");
  return p;
}
/** One-way, peppered hash: raw identifiers are never stored or returned. */
export function protectId(kind: string, value: string): string {
  return createHmac("sha256", pepper()).update(`${kind}:${value}`).digest("hex").slice(0, 40);
}
function networkOf(ip: string): string {
  if (ip.includes(":")) return ip.split(":").slice(0, 4).join(":");
  return ip.split(".").slice(0, 3).join(".");
}
/** A short label for "this kind of browser on this network", built from the two one-way hashes; null when either is unknown. */
export function sessionKey(uaHash: string | null, networkHash: string | null): string | null {
  return uaHash && networkHash ? `${uaHash.slice(0, 10)}.${networkHash.slice(0, 10)}` : null;
}
async function event(userId: string | null, name: string, level: string, details: Record<string, unknown>) {
  await db.from("security_events").insert({ user_id: userId, event: name, risk_level: level, details });
}
async function flagLink(a: string, b: string, ev: LinkEvidence, context: string) {
  const [x, y] = a < b ? [a, b] : [b, a];
  const reasons = Object.entries(ev).filter(([, v]) => v).map(([k]) => k);
  await db.from("account_link_reviews").upsert({ user_a: x, user_b: y, reasons, score: linkScore(ev), context }, { onConflict: "user_a,user_b,context", ignoreDuplicates: true });
}

export type SignalInput = { userId: string; deviceId: string; ip: string | null; userAgent: string | null; country: string | null; lat: number | null; lon: number | null };

/** Owners get an alert when a staff account signs in from an unfamiliar device. */
async function alertOwnersOfStaffLogin(userId: string, what: string) {
  const { data: roles } = await db.from("user_roles").select("user_id,role").in("role", ["owner", "admin", "moderator", "support"]);
  const rows = (roles ?? []) as { user_id: string; role: string }[];
  const staffRole = rows.find((r) => r.user_id === userId)?.role;
  if (!staffRole) return;
  const { data: p } = await db.from("profiles").select("username").eq("id", userId).maybeSingle();
  for (const o of rows.filter((r) => r.role === "owner" && r.user_id !== userId)) {
    await db.rpc("notify_user", { _user_id: o.user_id, _type: LOGIN_ALERT_TYPE, _category: LOGIN_ALERT_CATEGORY, _body: `Staff sign-in alert: @${p?.username ?? "staff"} (${staffRole}) signed in ${what}.`, _link: "/admin?tab=fraud_security" }).then(() => undefined, () => undefined);
  }
}

/** Record one session signal (at most every 6h per device) and raise review flags. Never restricts anyone. */
export async function recordSessionSignal(s: SignalInput) {
  const device_hash = protectId("device", s.deviceId);
  const since6h = new Date(Date.now() - 6 * 3_600_000).toISOString();
  const { data: recent } = await db.from("account_security_signals").select("id").eq("user_id", s.userId).eq("device_hash", device_hash).gte("created_at", since6h).limit(1);
  if (recent?.length) return { recorded: false };

  const ip_hash = s.ip ? protectId("ip", s.ip) : null;
  const network_hash = s.ip ? protectId("net", networkOf(s.ip)) : null;
  const { data: prior } = await db.from("account_security_signals").select("device_hash,ua_hash,network_hash,country,lat,lon,created_at").eq("user_id", s.userId).order("created_at", { ascending: false }).limit(200);
  const now = new Date().toISOString();
  const ua_hash = s.userAgent ? protectId("ua", s.userAgent) : null;
  await db.from("account_security_signals").insert({ user_id: s.userId, device_hash, ua_hash, ip_hash, network_hash, country: s.country, lat: s.lat, lon: s.lon });

  const history = (prior ?? []) as { device_hash: string | null; ua_hash: string | null; network_hash: string | null; country: string | null; lat: number | null; lon: number | null; created_at: string }[];
  if (isUnfamiliarDevice(history, device_hash)) {
    const newCountry = !!s.country && !history.some((h) => h.country === s.country);
    // The same kind of browser on the same network as before (a private window, cleared storage, a test browser).
    // The alert is always recorded with its own time; only the repeated announcement is held to once a day.
    const related = isRelatedSession(history, ua_hash, network_hash);
    const session = sessionKey(ua_hash, network_hash);
    let announcedInLastDay = false;
    if (related && session) {
      const { data: told } = await db.from("security_events").select("id").eq("user_id", s.userId).gte("created_at", new Date(Date.now() - 86_400_000).toISOString())
        .contains("details", { session, announced: true }).limit(1);
      announcedInLastDay = !!told?.length;
    }
    const announce = shouldAnnounce({ newCountry, related, announcedInLastDay });
    // Tell the member themselves; a failed notice never blocks the sign-in.
    if (announce) await db.rpc("notify_user", { _user_id: s.userId, _type: LOGIN_ALERT_TYPE, _category: LOGIN_ALERT_CATEGORY, _body: loginAlertBody(newCountry, s.country), _link: LOGIN_ALERT_LINK }).then(() => undefined, () => undefined);
    await event(s.userId, newCountry ? "new_device_new_country" : "new_device", newCountry ? "medium" : "low", { country: s.country, session, related, announced: announce });
    if (announce) await alertOwnersOfStaffLogin(s.userId, newCountry ? `from a new device in a new country (${s.country})` : "from a new device");
  }
  const lastLocated = history.find((h) => h.lat != null && h.lon != null);
  if (lastLocated && s.lat != null && s.lon != null && isImpossibleTravel({ lat: lastLocated.lat!, lon: lastLocated.lon!, at: lastLocated.created_at }, { lat: s.lat, lon: s.lon, at: now })) {
    await event(s.userId, "impossible_travel", "high", { from: lastLocated.country, to: s.country });
  }
  // Other accounts on the same device in the last 90 days → review only when evidence is strong enough.
  const since90 = new Date(Date.now() - 90 * 86_400_000).toISOString();
  const { data: shared } = await db.from("account_security_signals").select("user_id,network_hash").eq("device_hash", device_hash).neq("user_id", s.userId).gte("created_at", since90).limit(20);
  const others = new Map<string, boolean>();
  for (const r of shared ?? []) others.set(r.user_id, others.get(r.user_id) || (!!network_hash && r.network_hash === network_hash));
  for (const [other, sameNetwork] of others) {
    const ev: LinkEvidence = { sameDevice: true, sameNetwork };
    if (needsLinkReview(ev)) await flagLink(s.userId, other, ev, "account");
  }
  return { recorded: true };
}

/** Protected identity keys for a person: verified phone, normalised email, payout account. */
async function identityKeys(userId: string): Promise<{ keys: string[]; verified: boolean; username: string | null }> {
  const { data: p } = await db.from("profiles").select("username,phone,phone_verified,stripe_account_id").eq("id", userId).maybeSingle();
  if (!p) throw new Error("user_not_found");
  const keys: string[] = [];
  if (p.phone_verified && p.phone) keys.push(`phone:${protectId("phone", normalizePhone(p.phone))}`);
  if (p.stripe_account_id) keys.push(`payout:${protectId("payout", p.stripe_account_id)}`);
  const { data: u } = await db.auth.admin.getUserById(userId);
  const email = u?.user?.email_confirmed_at ? u.user.email : null;
  if (email) keys.push(`email:${protectId("email", normalizeEmail(email))}`);
  return { keys, verified: !!(p.phone_verified || p.stripe_account_id), username: p.username ?? null };
}

async function promoLog(enrollmentId: string | null, userId: string | null, actorId: string, action: string, note: string | null, details: Record<string, unknown> = {}) {
  await db.from("promotion_enrollment_events").insert({ enrollment_id: enrollmentId, user_id: userId, actor_id: actorId, action, note, details });
  await db.from("admin_action_log").insert({ admin_id: actorId, action: `promo_${action}`, target_table: "promotion_enrollments", target_id: enrollmentId, subject_user_id: userId, reason: note }).then(() => undefined, () => undefined);
}

async function resolveUser(term: string): Promise<string> {
  const t = term.trim().replace(/^@/, "");
  if (/^[0-9a-f-]{36}$/i.test(t)) return t;
  const { data } = await db.from("profiles").select("id").ilike("username", t).maybeSingle();
  if (!data) throw new Error("user_not_found");
  return data.id as string;
}

/** Enroll a verified seller. Any shared identity key with an existing enrollment blocks it and opens a review. */
export async function enrollSeller(adminId: string, userTerm: string, note: string) {
  await assertOwnerOrAdmin(adminId);
  const userId = await resolveUser(userTerm);
  const { keys, verified } = await identityKeys(userId);
  if (!verified) return { ok: false as const, reason: "not_verified" as const };
  const { data: byUser } = await db.from("promotion_enrollments").select("id").eq("program", "intro_3pct").or(`user_id.eq.${userId},linked_user_ids.cs.{${userId}}`).limit(1);
  const { data: byKey } = keys.length ? await db.from("promotion_enrollments").select("id,user_id").eq("program", "intro_3pct").overlaps("identity_keys", keys).limit(5) : { data: [] };
  const existing = [...(byUser ?? []), ...(byKey ?? [])][0];
  if (existing) {
    const other = (byKey ?? []).find((e: any) => e.user_id && e.user_id !== userId)?.user_id as string | undefined;
    if (other) await flagLink(userId, other, { sameVerifiedPhone: true }, "promotion");
    await event(userId, "duplicate_promotion_attempt", "medium", { enrollment_id: existing.id });
    await promoLog(existing.id, userId, adminId, "duplicate_blocked", note);
    return { ok: false as const, reason: "already_enrolled" as const };
  }
  const { data: row, error } = await db.from("promotion_enrollments").insert({ user_id: userId, identity_keys: keys, status: "eligible", cap_cents: INTRO_PROMO_CAP_CENTS, created_by: adminId, note }).select("id").single();
  if (error) throw new Error("enroll_failed");
  await promoLog(row.id, userId, adminId, "enrolled", note);
  return { ok: true as const, id: row.id as string };
}

export function promotionReleased(): boolean {
  return process.env.INTRO_PROMO_RELEASED === "true";
}

/** Starting the 14-day clock changes commission, so it stays off until the owner releases it. */
export async function activateEnrollment(adminId: string, id: string, note: string) {
  await assertOwnerOrAdmin(adminId);
  if (!promotionReleased()) return { ok: false as const, reason: "not_released" as const };
  const { data: e } = await db.from("promotion_enrollments").select("id,user_id,status").eq("id", id).maybeSingle();
  if (!e || e.status !== "eligible") return { ok: false as const, reason: "not_eligible" as const };
  const at = new Date();
  await db.from("promotion_enrollments").update({ status: "active", activated_at: at.toISOString(), expires_at: promoExpiresAt(at).toISOString(), activated_by: adminId }).eq("id", id).eq("status", "eligible");
  await promoLog(id, e.user_id, adminId, "activated", note);
  return { ok: true as const };
}

export async function setEnrollmentStatus(adminId: string, id: string, status: "revoked" | "eligible", note: string) {
  await assertOwnerOrAdmin(adminId);
  const { data: e } = await db.from("promotion_enrollments").select("id,user_id,status,activated_at").eq("id", id).maybeSingle();
  if (!e) throw new Error("not_found");
  // Reinstating never restarts a promotion that already ran.
  if (status === "eligible" && e.activated_at) return { ok: false as const, reason: "already_used" as const };
  await db.from("promotion_enrollments").update({ status }).eq("id", id);
  await promoLog(id, e.user_id, adminId, status === "revoked" ? "revoked" : "reinstated", note);
  return { ok: true as const };
}

export async function resolveLinkReview(adminId: string, id: string, status: "false_positive" | "confirmed_duplicate", note: string) {
  await assertOwnerOrAdmin(adminId);
  const { data: r } = await db.from("account_link_reviews").select("id,user_a,user_b").eq("id", id).maybeSingle();
  if (!r) throw new Error("not_found");
  await db.from("account_link_reviews").update({ status, note, reviewer_id: adminId, decided_at: new Date().toISOString() }).eq("id", id);
  await db.from("admin_action_log").insert({ admin_id: adminId, action: `link_review_${status}`, target_table: "account_link_reviews", target_id: id, subject_user_id: r.user_a, reason: note }).then(() => undefined, () => undefined);
  return { ok: true };
}

export async function resolveSecurityEvent(adminId: string, id: string, note: string) {
  await assertOwnerOrAdmin(adminId);
  await db.from("security_events").update({ status: "resolved", resolved_by: adminId, resolution_note: note, resolved_at: new Date().toISOString() }).eq("id", id);
  await db.from("admin_action_log").insert({ admin_id: adminId, action: "security_event_resolved", target_table: "security_events", target_id: id, reason: note }).then(() => undefined, () => undefined);
  return { ok: true };
}

async function names(ids: string[]): Promise<Map<string, string | null>> {
  const u = [...new Set(ids.filter(Boolean))];
  if (!u.length) return new Map();
  const { data } = await db.from("profiles").select("id,username").in("id", u);
  return new Map((data ?? []).map((p: any) => [p.id, p.username]));
}

export type PromoEnrollmentRow = { id: string; userId: string | null; username: string | null; linkedAccounts: number; status: string; usedCents: number; capCents: number; remainingCents: number; activatedAt: string | null; expiresAt: string | null; note: string | null };
export type LinkReviewRow = { id: string; a: string; b: string; reasons: string[]; score: number; context: string; status: string; note: string | null; createdAt: string };
export type SecurityEventRow = { id: string; username: string | null; event: string; level: string; country: string | null; status: string; note: string | null; createdAt: string };
export type PromoHistoryRow = { id: string; action: string; username: string | null; actor: string | null; note: string | null; createdAt: string };
export type PromotionOverview = { released: boolean; enrollments: PromoEnrollmentRow[]; links: LinkReviewRow[]; events: SecurityEventRow[]; history: PromoHistoryRow[] };

/** Admin overview. Never returns identity keys or hashes. */
export async function promotionOverview(adminId: string): Promise<PromotionOverview> {
  await assertOwnerOrAdmin(adminId);
  const [en, links, evs, hist] = await Promise.all([
    db.from("promotion_enrollments").select("id,user_id,linked_user_ids,status,cap_cents,used_cents,activated_at,expires_at,note,created_at").order("created_at", { ascending: false }).limit(200),
    db.from("account_link_reviews").select("id,user_a,user_b,reasons,score,context,status,note,created_at").order("created_at", { ascending: false }).limit(100),
    db.from("security_events").select("id,user_id,event,risk_level,details,status,resolution_note,created_at").order("created_at", { ascending: false }).limit(100),
    db.from("promotion_enrollment_events").select("id,enrollment_id,user_id,actor_id,action,note,created_at").order("created_at", { ascending: false }).limit(50),
  ]);
  const n = await names([...(en.data ?? []).map((e: any) => e.user_id), ...(links.data ?? []).flatMap((l: any) => [l.user_a, l.user_b]), ...(evs.data ?? []).map((e: any) => e.user_id), ...(hist.data ?? []).flatMap((h: any) => [h.user_id, h.actor_id])]);
  const at = new Date();
  return {
    released: promotionReleased(),
    enrollments: (en.data ?? []).map((e: any) => {
      const p = { status: e.status, activatedAt: e.activated_at, capCents: Number(e.cap_cents), usedCents: Number(e.used_cents) };
      return { id: e.id as string, userId: e.user_id as string | null, username: n.get(e.user_id) ?? null, linkedAccounts: (e.linked_user_ids ?? []).length as number, status: promoDisplayStatus(p, at), usedCents: p.usedCents, capCents: p.capCents, remainingCents: e.status === "active" ? promoRemainingCents(p, at) : e.status === "eligible" ? p.capCents : 0, activatedAt: e.activated_at as string | null, expiresAt: e.expires_at as string | null, note: e.note as string | null };
    }),
    links: (links.data ?? []).map((l: any) => ({ id: l.id as string, a: n.get(l.user_a) ?? l.user_a, b: n.get(l.user_b) ?? l.user_b, reasons: (l.reasons ?? []) as string[], score: l.score as number, context: l.context as string, status: l.status as string, note: l.note as string | null, createdAt: l.created_at as string })),
    events: (evs.data ?? []).map((e: any) => ({ id: e.id as string, username: n.get(e.user_id) ?? null, event: e.event as string, level: e.risk_level as string, country: (e.details?.country ?? e.details?.to ?? null) as string | null, status: e.status as string, note: e.resolution_note as string | null, createdAt: e.created_at as string })),
    history: (hist.data ?? []).map((h: any) => ({ id: h.id as string, action: h.action as string, username: n.get(h.user_id) ?? null, actor: n.get(h.actor_id) ?? null, note: h.note as string | null, createdAt: h.created_at as string })),
  };
}
