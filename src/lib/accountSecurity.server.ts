import { SIGN_IN_EVENTS } from "./signInAlerts";
import { createHmac } from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { assertOwnerOrAdmin } from "./trustSafety.server";
import { assessSignInRisk, investigationEvent, DISTANT_SESSION_KM } from "./signInRisk";
import { distanceKm, isImpossibleTravel, linkScore, needsLinkReview, normalizeEmail, normalizePhone, type LinkEvidence } from "./accountRisk";
import { LOGIN_ALERT_CATEGORY, LOGIN_ALERT_LINK, LOGIN_ALERT_TYPE, RECOGNISED_EVENT, RECOGNISED_NOTE, ROUTINE_DEVICE_NOTE, LOCATION_EVENT, LOCATION_NOTE, SIGNAL_INTERVAL_MS, browserFamily, loginAlertBody, signInVerdict } from "./loginAlert";
import { FORGOTTEN_EVENT, forgottenSince } from "./trustedDevices";
import { promoDeliveryProgress, promoDisplayStatus, promoRemainingCents, INTRO_PROMO_CAP_CENTS } from "./introPromotion";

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
/** A short label for "this kind of browser on this network", built from the two one-way hashes; null when the browser is unknown.
 *  A sign-in with no network reported gets its own label ("none"), so those are grouped only with each other. */
export function sessionKey(uaHash: string | null, networkHash: string | null): string | null {
  return uaHash ? `${uaHash.slice(0, 10)}.${networkHash ? networkHash.slice(0, 10) : "none"}` : null;
}
async function event(userId: string | null, name: string, level: string, details: Record<string, unknown>) {
  await db.from("security_events").insert({ user_id: userId, event: name, risk_level: level, details });
}
async function flagLink(a: string, b: string, ev: LinkEvidence, context: string) {
  const [x, y] = a < b ? [a, b] : [b, a];
  const reasons = Object.entries(ev).filter(([, v]) => v).map(([k]) => k);
  await db.from("account_link_reviews").upsert({ user_a: x, user_b: y, reasons, score: linkScore(ev), context }, { onConflict: "user_a,user_b,context", ignoreDuplicates: true });
}

export type SignalInput = { userId: string; deviceId: string; ip: string | null; userAgent: string | null; country: string | null; lat: number | null; lon: number | null;
  /** Approximate state or region and city, when the hosting edge reports them; kept only on an investigation record. */
  region?: string | null; city?: string | null };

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
  const since6h = new Date(Date.now() - SIGNAL_INTERVAL_MS).toISOString();
  const ip_hash = s.ip ? protectId("ip", s.ip) : null;
  const network_hash = s.ip ? protectId("net", networkOf(s.ip)) : null;
  const family = browserFamily(s.userAgent);
  // Records written before browsers were grouped by kind hold the full browser description; both are looked up.
  const legacyUa = s.userAgent ? protectId("ua", s.userAgent) : null;
  const ua_hash = family ? protectId("uaf", family) : legacyUa;
  const uaKeys = [ua_hash, legacyUa].filter((k): k is string => !!k);
  const signals = () => db.from("account_security_signals").select("id").eq("user_id", s.userId);
  const onNetwork = (q: any) => (network_hash ? q.eq("network_hash", network_hash) : q.is("network_hash", null));
  // Each question is asked of the account's whole history, never of a recent window: a busy account's older
  // devices used to fall outside the last 200 records and were announced as new again.
  const [recent, any, device, browser, country, located, forgotten, anyCountry] = await Promise.all([
    signals().eq("device_hash", device_hash).gte("created_at", since6h).limit(1),
    signals().limit(1),
    db.from("account_security_signals").select("created_at").eq("user_id", s.userId).eq("device_hash", device_hash).order("created_at", { ascending: false }).limit(1),
    uaKeys.length ? onNetwork(signals().in("ua_hash", uaKeys)).limit(1) : Promise.resolve({ data: [], error: null }),
    s.country ? signals().eq("country", s.country).limit(1) : Promise.resolve({ data: [], error: null }),
    db.from("account_security_signals").select("country,lat,lon,created_at").eq("user_id", s.userId).not("lat", "is", null).not("lon", "is", null).order("created_at", { ascending: false }).limit(1),
    // A device the member removed from their recognised devices is announced again on its next sign-in.
    db.from("security_events").select("created_at").eq("user_id", s.userId).eq("event", FORGOTTEN_EVENT).eq("details->>device", device_hash).order("created_at", { ascending: false }).limit(1),
    // Whether any earlier sign-in has a known country at all: without one there is nothing to call a country "new" against.
    signals().not("country", "is", null).limit(1),
  ]);
  if (recent.error) throw new Error("signal_history_unreadable");
  if (recent.data?.length) return { recorded: false };

  const now = new Date().toISOString();
  const added = await db.from("account_security_signals").insert({ user_id: s.userId, device_hash, ua_hash, ip_hash, network_hash, country: s.country, lat: s.lat, lon: s.lon }).select("id").single();
  if (added.error) throw new Error("signal_not_recorded");
  // Two tabs opening together both get here; only the first record of this device in the window is judged.
  const first = await db.from("account_security_signals").select("id").eq("user_id", s.userId).eq("device_hash", device_hash).gte("created_at", since6h).order("created_at", { ascending: true }).order("id", { ascending: true }).limit(1);
  if (first.error || first.data?.[0]?.id !== added.data.id) return { recorded: true };

  // A history that could not be read is "unknown": the sign-in is recorded, and nobody is told a device is new on a guess.
  if (any.error || device.error || browser.error || country.error || forgotten.error || located.error || anyCountry.error) {
    console.error("sign-in history unreadable; no alert decided", s.userId);
  } else {
    // "New country" needs an earlier sign-in with a known country to compare with; records that hold no country prove nothing.
    const newCountry = !!anyCountry.data?.length && !!s.country && !country.data?.length;
    const lastSeen = ((device.data ?? []) as { created_at: string }[]).map((r) => r.created_at).sort().pop() ?? null;
    const forgottenAt = ((forgotten.data ?? []) as { created_at: string }[]).map((r) => r.created_at).sort().pop() ?? null;
    const verdict = signInVerdict({ hasHistory: !!any.data?.length, deviceKnown: !!device.data?.length, browserKnownOnNetwork: !!browser.data?.length, newCountry, deviceForgotten: forgottenSince(lastSeen, forgottenAt) });
    const session = sessionKey(ua_hash, network_hash);
    const here = s.lat != null && s.lon != null ? { lat: s.lat, lon: s.lon } : null;
    const lastLocated = (located.data ?? [])[0] as { country: string | null; lat: number; lon: number; created_at: string } | undefined;
    const impossibleTravel = !!(lastLocated && here && isImpossibleTravel({ lat: lastLocated.lat, lon: lastLocated.lon, at: lastLocated.created_at }, { ...here, at: now }));
    // Another device of this account active within the last hour, and how far away it is.
    let concurrentDistanceKm: number | null = null, concurrentAlsoUnfamiliar = false;
    if (here && verdict !== "first") {
      const hourAgo = new Date(Date.now() - 3_600_000).toISOString(), dayAgo = new Date(Date.now() - 86_400_000).toISOString();
      const near = await db.from("account_security_signals").select("device_hash,lat,lon,created_at").eq("user_id", s.userId).neq("device_hash", device_hash).not("lat", "is", null).gte("created_at", hourAgo).limit(20);
      let farthest: string | null = null;
      for (const r of (near.data ?? []) as { device_hash: string; lat: number | null; lon: number | null }[]) {
        if (r.lat == null || r.lon == null) continue;
        const km = distanceKm(here, { lat: r.lat, lon: r.lon });
        if (concurrentDistanceKm == null || km > concurrentDistanceKm) { concurrentDistanceKm = km; farthest = r.device_hash; }
      }
      if (farthest && concurrentDistanceKm != null && concurrentDistanceKm >= DISTANT_SESSION_KM) {
        const older = await db.from("account_security_signals").select("id").eq("user_id", s.userId).eq("device_hash", farthest).lt("created_at", dayAgo).limit(1);
        concurrentAlsoUnfamiliar = !older.error && !older.data?.length;
      }
    }
    const distant = concurrentDistanceKm != null && concurrentDistanceKm >= DISTANT_SESSION_KM;
    // Purchases, payment problems and account changes are read only when the sign-in itself is unusual.
    let extra = { recentPurchases: 0, paymentRiskSignals: 0, openFraudFlags: 0, recentAccountChanges: 0, deliveredOrders: 0 };
    if (verdict === "unfamiliar" || newCountry || impossibleTravel || distant) {
      const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
      const size = (r: { data?: unknown[] | null; error?: unknown }) => (r.error ? 0 : (r.data ?? []).length);
      const [bought, pay, flags, changes, delivered] = await Promise.all([
        db.from("orders").select("id").eq("buyer_id", s.userId).not("paid_at", "is", null).gte("paid_at", ago(2)).limit(10),
        db.from("buyer_risk_signals").select("id").eq("user_id", s.userId).gte("created_at", ago(14 * 24)).limit(10),
        db.from("fraud_flags").select("id").eq("user_id", s.userId).is("resolved_at", null).limit(10),
        db.from("account_audit_log").select("id").eq("subject_user_id", s.userId).in("event_type", ["username_changed", "store_name_changed", "payout_issue", "verification_status_changed"]).gte("occurred_at", ago(48)).limit(10),
        db.from("orders").select("id").eq("buyer_id", s.userId).not("delivered_at", "is", null).limit(5),
      ]);
      extra = { recentPurchases: size(bought), paymentRiskSignals: size(pay), openFraudFlags: size(flags), recentAccountChanges: size(changes), deliveredOrders: size(delivered) };
    }
    const risk = assessSignInRisk({ verdict, newCountry, impossibleTravel, concurrentDistanceKm, concurrentAlsoUnfamiliar, ...extra });
    const details = { country: s.country, region: s.region ?? null, city: s.city ?? null, session, score: risk.score, reasons: risk.reasons, advice: risk.advice };
    if (verdict === "unfamiliar") {
      // Tell the member themselves; a failed notice never blocks the sign-in.
      await db.rpc("notify_user", { _user_id: s.userId, _type: LOGIN_ALERT_TYPE, _category: LOGIN_ALERT_CATEGORY, _body: loginAlertBody(newCountry, s.country), _link: LOGIN_ALERT_LINK }).then(() => undefined, () => undefined);
      await alertOwnersOfStaffLogin(s.userId, newCountry ? `from a new device in a new country (${s.country})` : "from a new device");
    }
    if (risk.investigate) {
      // Several signals together: an open investigation for staff. Nobody is restricted by this record.
      await event(s.userId, investigationEvent(risk), risk.level, { ...details, ...(impossibleTravel ? { from: lastLocated?.country ?? null, to: s.country } : {}), related: false, announced: verdict === "unfamiliar" });
    } else if (verdict === "unfamiliar") {
      // One signal alone: kept in the history with its own time, already closed. It needs no staff review.
      await db.from("security_events").insert({ user_id: s.userId, event: "new_device", risk_level: "low", status: "resolved", resolved_at: now, resolution_note: ROUTINE_DEVICE_NOTE, details: { ...details, related: false, announced: true } });
    } else if (verdict === "recognised") {
      // Kept in the history with its own time, already closed: it is not an alert and needs no review.
      await db.from("security_events").insert({ user_id: s.userId, event: RECOGNISED_EVENT, risk_level: "low", status: "resolved", resolved_at: now, resolution_note: RECOGNISED_NOTE, details: { ...details, related: true, announced: false } });
    } else if (newCountry || impossibleTravel || distant) {
      // A known device somewhere new (travel, a changing mobile network): recorded and closed.
      await db.from("security_events").insert({ user_id: s.userId, event: LOCATION_EVENT, risk_level: "low", status: "resolved", resolved_at: now, resolution_note: LOCATION_NOTE, details: { ...details, related: true, announced: false } });
    }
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
async function identityKeys(userId: string): Promise<{ keys: string[]; username: string | null }> {
  const { data: p } = await db.from("profiles").select("username,phone,phone_verified,stripe_account_id").eq("id", userId).maybeSingle();
  if (!p) throw new Error("user_not_found");
  const keys: string[] = [];
  if (p.phone_verified && p.phone) keys.push(`phone:${protectId("phone", normalizePhone(p.phone))}`);
  if (p.stripe_account_id) keys.push(`payout:${protectId("payout", p.stripe_account_id)}`);
  const { data: u } = await db.auth.admin.getUserById(userId);
  const email = u?.user?.email_confirmed_at ? u.user.email : null;
  if (email) keys.push(`email:${protectId("email", normalizeEmail(email))}`);
  return { keys, username: p.username ?? null };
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

/** Accounts staff confirmed belong to the same person as `userId`. */
async function confirmedLinkedAccounts(userId: string): Promise<string[]> {
  const { data } = await db.from("account_link_reviews").select("user_a,user_b").eq("status", "confirmed_duplicate").or(`user_a.eq.${userId},user_b.eq.${userId}`).limit(50);
  return [...new Set(((data ?? []) as any[]).map((r) => (r.user_a === userId ? r.user_b : r.user_a) as string).filter((x) => x && x !== userId))];
}

/** Why the database would refuse to start the promotion for this seller; empty when they qualify. */
async function promoBlockers(userId: string | null, linked: string[]): Promise<string[]> {
  if (!userId) return ["no_account"];
  const { data, error } = await db.rpc("intro_promo_eligibility", { _user_id: userId, _linked: linked });
  if (error) throw new Error("eligibility_check_failed");
  return (data ?? []) as string[];
}

/**
 * Enroll a new seller: approved, identity verified, payout setup complete, no earlier successful sale.
 * Accounts already confirmed as the same person are recorded with it and their identity keys are included,
 * so any shared identity with an existing enrollment blocks it and opens a review.
 */
export async function enrollSeller(adminId: string, userTerm: string, note: string) {
  await assertOwnerOrAdmin(adminId);
  const userId = await resolveUser(userTerm);
  const own = await identityKeys(userId);
  const linked = await confirmedLinkedAccounts(userId);
  const keys = new Set(own.keys);
  for (const other of linked) {
    const k = await identityKeys(other).catch(() => null);
    for (const key of k?.keys ?? []) keys.add(key);
  }
  const allKeys = [...keys];
  const everyone = [userId, ...linked];
  const { data: byUser } = await db.from("promotion_enrollments").select("id").eq("program", "intro_3pct").or(everyone.map((id) => `user_id.eq.${id},linked_user_ids.cs.{${id}}`).join(",")).limit(1);
  const { data: byKey } = allKeys.length ? await db.from("promotion_enrollments").select("id,user_id").eq("program", "intro_3pct").overlaps("identity_keys", allKeys).limit(5) : { data: [] };
  const existing = [...(byUser ?? []), ...(byKey ?? [])][0];
  if (existing) {
    const other = (byKey ?? []).find((e: any) => e.user_id && e.user_id !== userId)?.user_id as string | undefined;
    if (other) await flagLink(userId, other, { sameVerifiedPhone: true }, "promotion");
    await event(userId, "duplicate_promotion_attempt", "medium", { enrollment_id: existing.id });
    await promoLog(existing.id, userId, adminId, "duplicate_blocked", note);
    return { ok: false as const, reason: "already_enrolled" as const };
  }
  const blockers = await promoBlockers(userId, linked);
  if (blockers.length) {
    await promoLog(null, userId, adminId, "enrollment_refused", note, { blockers });
    return { ok: false as const, reason: "not_qualified" as const, blockers };
  }
  const { data: row, error } = await db.from("promotion_enrollments").insert({ user_id: userId, linked_user_ids: linked, identity_keys: allKeys, status: "eligible", cap_cents: INTRO_PROMO_CAP_CENTS, created_by: adminId, note }).select("id").single();
  // The database refuses a second enrollment for the same seller (0200); that is the answer even when two staff enroll at once.
  if (error?.code === "23505") {
    await event(userId, "duplicate_promotion_attempt", "medium", { refused_by: "database" });
    return { ok: false as const, reason: "already_enrolled" as const };
  }
  if (error) throw new Error("enroll_failed");
  await promoLog(row.id, userId, adminId, "enrolled", note, { linked_accounts: linked.length });
  return { ok: true as const, id: row.id as string };
}

export function promotionReleased(): boolean {
  return process.env.INTRO_PROMO_RELEASED === "true";
}

/** Approving gives the seller the offer; the 14 days start with their first paid sale (the database starts them). It changes commission, so it stays off until the owner releases it. */
export async function activateEnrollment(adminId: string, id: string, note: string) {
  await assertOwnerOrAdmin(adminId);
  if (!promotionReleased()) return { ok: false as const, reason: "not_released" as const };
  const { data: e } = await db.from("promotion_enrollments").select("id,user_id,status,identity_keys,linked_user_ids").eq("id", id).maybeSingle();
  if (!e || e.status !== "eligible") return { ok: false as const, reason: "not_eligible" as const };
  // Keep the identity history current: details verified since enrollment are added, never removed.
  if (e.user_id) {
    const known = new Set<string>((e.identity_keys ?? []) as string[]);
    const linked = new Set<string>((e.linked_user_ids ?? []) as string[]);
    const before = known.size + linked.size;
    for (const other of await confirmedLinkedAccounts(e.user_id)) linked.add(other);
    for (const who of [e.user_id as string, ...linked]) for (const key of (await identityKeys(who).catch(() => null))?.keys ?? []) known.add(key);
    if (known.size + linked.size !== before) {
      const upd = await db.from("promotion_enrollments").update({ identity_keys: [...known], linked_user_ids: [...linked] }).eq("id", id);
      if (upd.error?.code === "23505") {
        await event(e.user_id, "duplicate_promotion_attempt", "medium", { enrollment_id: id, refused_by: "database", at: "activation" });
        await promoLog(id, e.user_id, adminId, "duplicate_blocked", note);
        return { ok: false as const, reason: "already_enrolled" as const };
      }
      if (upd.error) throw new Error("activate_failed");
      e.linked_user_ids = [...linked];
    }
  }
  const blockers = await promoBlockers(e.user_id, (e.linked_user_ids ?? []) as string[]);
  if (blockers.length) {
    await promoLog(id, e.user_id, adminId, "activation_refused", note, { blockers });
    return { ok: false as const, reason: "not_qualified" as const, blockers };
  }
  const at = new Date();
  const started = await db.from("promotion_enrollments").update({ status: "active", activated_at: at.toISOString(), activated_by: adminId }).eq("id", id).eq("status", "eligible").select("id");
  // The database repeats the same checks (0201) and has the final say.
  if (started.error?.code === "23514") {
    const again = await promoBlockers(e.user_id, (e.linked_user_ids ?? []) as string[]);
    // No eligibility reason means the database still holds the earlier approval rule (the first-sale package is not applied yet).
    if (!again.length) return { ok: false as const, reason: "rules_not_applied" as const };
    return { ok: false as const, reason: "not_qualified" as const, blockers: again };
  }
  if (started.error) throw new Error("activate_failed");
  if (!started.data?.length) return { ok: false as const, reason: "not_eligible" as const };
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

export type PromoEnrollmentRow = { id: string; userId: string | null; username: string | null; linkedAccounts: number; status: string; usedCents: number; /** Part of usedCents confirmed by delivery; null when the sales could not be read. */ deliveredCents: number | null; onTheWayCents: number | null; capCents: number; remainingCents: number; activatedAt: string | null; /** When the first paid sale started the 14 days; null while waiting for it (or under the earlier rule). */ firstSaleAt: string | null; /** End of the guaranteed 14 days. */ expiresAt: string | null; /** Eligible successful payments toward the 15 (delivery not required); null when they could not be read. */ completedSales: number | null; minSales: number; note: string | null };
export type LinkReviewRow = { id: string; a: string; b: string; reasons: string[]; score: number; context: string; status: string; note: string | null; createdAt: string };
export type SecurityEventRow = { id: string; username: string | null; event: string; level: string; country: string | null; status: string; note: string | null; createdAt: string };
export type PromoHistoryRow = { id: string; action: string; username: string | null; actor: string | null; note: string | null; createdAt: string };
export type PromotionOverview = { released: boolean; enrollments: PromoEnrollmentRow[]; links: LinkReviewRow[]; events: SecurityEventRow[]; history: PromoHistoryRow[] };

/** Admin overview. Never returns identity keys or hashes. */
export async function promotionOverview(adminId: string): Promise<PromotionOverview> {
  await assertOwnerOrAdmin(adminId);
  const [en, links, evs, hist] = await Promise.all([
    db.from("promotion_enrollments").select("*").order("created_at", { ascending: false }).limit(200),
    db.from("account_link_reviews").select("id,user_a,user_b,reasons,score,context,status,note,created_at").order("created_at", { ascending: false }).limit(100),
    // Sign-in alerts are reviewed in Security alerts; only promotion and linked-account alerts belong here.
    db.from("security_events").select("id,user_id,event,risk_level,details,status,resolution_note,created_at").not("event", "in", `(${SIGN_IN_EVENTS.join(",")})`).order("created_at", { ascending: false }).limit(100),
    db.from("promotion_enrollment_events").select("id,enrollment_id,user_id,actor_id,action,note,created_at").order("created_at", { ascending: false }).limit(50),
  ]);
  const n = await names([...(en.data ?? []).map((e: any) => e.user_id), ...(links.data ?? []).flatMap((l: any) => [l.user_a, l.user_b]), ...(evs.data ?? []).map((e: any) => e.user_id), ...(hist.data ?? []).flatMap((h: any) => [h.user_id, h.actor_id])]);
  // Delivered vs still on the way, per enrollment (display only; the commission rules are unchanged).
  const progress = new Map<string, { promoCents: number; returnedCents: number; delivered: boolean }[]>();
  let progressRead = true;
  try {
    const enrollmentIds = (en.data ?? []).map((e: any) => e.id);
    const rows: any[] = [];
    for (let from = 0; enrollmentIds.length > 0; from += 1000) {
      // Complete read or no figure at all: a partial list would show a wrong amount.
      if (from >= 10_000) throw new Error("too many promotion sales to total here");
      const page = await db.from("promotion_order_usage").select("enrollment_id,order_id,promo_cents,returned_cents").eq("status", "applied").in("enrollment_id", enrollmentIds).order("order_id", { ascending: true }).range(from, from + 999);
      if (page.error) throw new Error(page.error.message);
      rows.push(...(page.data ?? []));
      if ((page.data ?? []).length < 1000) break;
    }
    const usage = { data: rows };
    const orderIds = rows.map((u: any) => u.order_id);
    const delivered = new Set<string>();
    for (let i = 0; i < orderIds.length; i += 200) {
      const o = await db.from("orders").select("id,delivered_at,carrier_delivered_at").in("id", orderIds.slice(i, i + 200));
      if (o.error) throw new Error(o.error.message);
      for (const r of o.data ?? []) if (r.delivered_at || r.carrier_delivered_at) delivered.add(r.id);
    }
    for (const u of usage.data ?? []) progress.set(u.enrollment_id, [...(progress.get(u.enrollment_id) ?? []), { promoCents: Number(u.promo_cents), returnedCents: Number(u.returned_cents ?? 0), delivered: delivered.has(u.order_id) }]);
  } catch (e) { progressRead = false; console.error("promotion delivery progress unreadable", (e as Error).message); }
  const at = new Date();
  // Eligible paid sales are counted by the database step that decides the extension, never re-counted here.
  const completed = new Map<string, number>();
  await Promise.all((en.data ?? []).filter((e: any) => e.first_sale_at && e.user_id).map(async (e: any) => {
    const r = await db.rpc("intro_promo_progress", { _seller_id: e.user_id });
    if (r.error) console.error("promotion progress unreadable", r.error.message);
    else if (r.data && r.data.enrollment_id === e.id) completed.set(e.id, Number(r.data.completed_sales));
  }));
  return {
    released: promotionReleased(),
    enrollments: (en.data ?? []).map((e: any) => {
      const minSales = Number(e.min_sales ?? 15), done = completed.get(e.id) ?? null;
      // Unread completed sales count as "enough", so the screen never promises an extension it cannot confirm.
      const p = { status: e.status, activatedAt: e.activated_at, capCents: Number(e.cap_cents), usedCents: Number(e.used_cents), firstSaleAt: e.first_sale_at ?? null, minimumEndsAt: e.expires_at ?? null, completedSales: done ?? minSales, minSales };
      return { id: e.id as string, userId: e.user_id as string | null, username: n.get(e.user_id) ?? null, linkedAccounts: (e.linked_user_ids ?? []).length as number, status: promoDisplayStatus(p, at), usedCents: p.usedCents, ...(progressRead ? promoDeliveryProgress(progress.get(e.id) ?? []) : { deliveredCents: null, onTheWayCents: null }), capCents: p.capCents, remainingCents: e.status === "active" ? promoRemainingCents(p, at) : e.status === "eligible" ? p.capCents : 0, activatedAt: e.activated_at as string | null, firstSaleAt: (e.first_sale_at ?? null) as string | null, expiresAt: e.expires_at as string | null, completedSales: e.first_sale_at ? done : 0, minSales, note: e.note as string | null };
    }),
    links: (links.data ?? []).map((l: any) => ({ id: l.id as string, a: n.get(l.user_a) ?? l.user_a, b: n.get(l.user_b) ?? l.user_b, reasons: (l.reasons ?? []) as string[], score: l.score as number, context: l.context as string, status: l.status as string, note: l.note as string | null, createdAt: l.created_at as string })),
    events: (evs.data ?? []).map((e: any) => ({ id: e.id as string, username: n.get(e.user_id) ?? null, event: e.event as string, level: e.risk_level as string, country: (e.details?.country ?? e.details?.to ?? null) as string | null, status: e.status as string, note: e.resolution_note as string | null, createdAt: e.created_at as string })),
    history: (hist.data ?? []).map((h: any) => ({ id: h.id as string, action: h.action as string, username: n.get(h.user_id) ?? null, actor: n.get(h.actor_id) ?? null, note: h.note as string | null, createdAt: h.created_at as string })),
  };
}

/** A person's protected identity keys (their own and those of accounts confirmed as theirs) and those linked accounts. Used for "one per person" checks; raw identifiers are never returned. */
export async function personIdentity(userId: string): Promise<{ keys: string[]; linked: string[] }> {
  const own = await identityKeys(userId);
  const linked = await confirmedLinkedAccounts(userId);
  const keys = new Set(own.keys);
  for (const other of linked) {
    const k = await identityKeys(other).catch(() => null);
    for (const key of k?.keys ?? []) keys.add(key);
  }
  return { keys: [...keys], linked };
}
/** The protected key an exact email or phone would have, for an authorised lookup that never stores or returns the value itself. */
export function identityLookupKey(kind: "email" | "phone", value: string): string {
  return `${kind}:${protectId(kind, kind === "email" ? normalizeEmail(value) : normalizePhone(value))}`;
}
