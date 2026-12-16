import type {
  ActionResult, AddressMode, AddressResult, CheckInResult, OwnerFinanceView, PickupAppointment, PickupCase, PickupSummary, ProgrammeState, SafetyAnswer, SafetyAnswerResult,
  SellerDebtView, StaffOverview, WalletView,
} from "./pickupCenter";
import { BLOCKER_LABELS, MUTUAL_FIND_REASONS, type MutualFindResult } from "./pickupCenter";
import type { SafeExitState } from "./safeExit";
import { safeExitState } from "./safeExit.server";

const NOT_YET: Record<string, string> = { too_early: "It's too early for that step.", expired: "The appointment window has passed.", already_used: "That has already been used for this appointment.", not_ready: "That step isn't available yet." };

/**
 * Server side of Local Pickup protection. Every step is a service-only database step that takes the VERIFIED member id,
 * so a browser can never act for someone else. Missing steps return an empty state. Switching the programme off blocks
 * new pickups and money changes, but existing paid pickups keep working — nothing here decides money or outcomes itself.
 */
type Db = any;
const MISSING = new Set(["PGRST202", "PGRST205", "42P01", "42883", "42501"]);
const n = (v: unknown) => Number(v ?? 0);
const iso = (v: unknown) => (v == null ? null : String(v));

function refusal(error: { code?: string; message?: string }): { ok: false; unavailable: boolean; error: string } {
  if (MISSING.has(error.code ?? "")) return { ok: false, unavailable: true, error: "Local Pickup isn't switched on yet." };
  // P0001 = a rule written for members ("the member still has time to respond"). Anything else stays private.
  if (error.code === "P0001" && error.message) {
    const m = error.message.trim();
    if (/switched off/i.test(m)) return { ok: false, unavailable: true, error: "Local Pickup isn't switched on yet." };
    return { ok: false, unavailable: false, error: m.charAt(0).toUpperCase() + m.slice(1) + (m.endsWith(".") ? "" : ".") };
  }
  console.error("[pickup-center]", error.code, error.message);
  return { ok: false, unavailable: false, error: "That didn't go through. Please try again." };
}
async function act(db: Db, fn: string, args: Record<string, unknown>): Promise<ActionResult> {
  const { data, error } = await db.rpc(fn, args);
  if (error) return refusal(error);
  // Some steps answer { ok: false, ... } instead of refusing outright, so the attempt itself stays on record.
  if (data && typeof data === "object" && (data as any).ok === false) {
    const d = data as { reason?: string; missing?: string[] };
    const missing = Array.isArray(d.missing) ? d.missing.map((m) => BLOCKER_LABELS[m] ?? m) : [];
    return { ok: false, unavailable: false, error: missing.length ? `Still needed: ${missing.join("; ")}.` : NOT_YET[d.reason ?? ""] ?? "That step isn't available yet." };
  }
  return { ok: true };
}

export async function programmeState(db: Db): Promise<ProgrammeState> {
  const { data, error } = await db.from("pickup_protection_settings").select("enabled").limit(1);
  if (error) {
    if (!MISSING.has(error.code ?? "")) console.error("[pickup-center] state", error.code, error.message);
    return { installed: false, enabled: false };
  }
  return { installed: true, enabled: data?.[0]?.enabled === true };
}

async function hasRole(db: Db, userId: string, roles: string[]): Promise<boolean> {
  const { data } = await db.from("user_roles").select("role").eq("user_id", userId).in("role", roles);
  return !!data?.length;
}
export async function assertPickupStaff(db: Db, userId: string) { if (!(await hasRole(db, userId, ["owner", "admin"]))) throw new Error("forbidden"); }
export async function assertPickupOwner(db: Db, userId: string) { if (!(await hasRole(db, userId, ["owner"]))) throw new Error("forbidden"); }

/** The caller's own pickups, as buyer and as seller. Never includes the meeting address or the code. */
export async function listPickups(db: Db, userId: string): Promise<{ state: ProgrammeState; pickups: PickupSummary[] }> {
  const state = await programmeState(db);
  if (!state.installed) return { state, pickups: [] };
  const { data, error } = await db.from("order_pickup_details")
    .select("order_id,merchandise_cents,protection_fee_cents,deadline_at,max_deadline_at,buyer_extension_at,seller_extension_at,hold_reason,cancelled_at,created_at,orders!inner(title,buyer_id,seller_id)")
    .or(`buyer_id.eq.${userId},seller_id.eq.${userId}`, { referencedTable: "orders" })
    .order("created_at", { ascending: false }).limit(100);
  if (error) { console.error("[pickup-center] list", error.code, error.message); return { state, pickups: [] }; }
  const rows = (data ?? []) as any[];
  const ids = rows.map((r) => String(r.order_id));
  if (!ids.length) return { state, pickups: [] };
  const [appts, hands, cases] = await Promise.all([
    db.from("order_pickup_appointments").select("id,order_id,proposed_by,starts_at,status,coordination_extended_at,postponed_at,created_at").in("order_id", ids).in("status", ["proposed", "confirmed", "completed", "superseded"]).order("created_at", { ascending: false }),
    db.from("order_pickup_handoffs").select("order_id,accepted_at,picked_up_at,code_expires_at").in("order_id", ids),
    db.from("order_pickup_cases").select("id,order_id,kind,status,respond_by,against,reported_by,response,created_at").in("order_id", ids).in("status", ["awaiting_response", "under_review"]).order("created_at", { ascending: false }),
  ]);
  const handBy = new Map<string, any>(((hands.data ?? []) as any[]).map((h) => [String(h.order_id), h]));
  const open = rows.filter((r) => !r.cancelled_at && !handBy.get(String(r.order_id))?.picked_up_at).slice(0, 40);
  const blockerList = await Promise.all(open.map((r) => db.rpc("pickup_handover_blockers", { _order_id: r.order_id })));
  const blockers = new Map<string, string[]>(open.map((r, i) => [String(r.order_id), Array.isArray(blockerList[i]?.data) ? (blockerList[i].data as string[]) : ["appointment"]]));
  // Safety check-ins use the server's clock: while both people are at the meeting place, each look at this page also asks
  // the database whether a check-in is due (asking twice sends nothing twice). The scheduled job covers closed pages.
  const meeting = open.filter((r) => { const b = blockers.get(String(r.order_id)) ?? []; return !["appointment", "buyer_arrival", "seller_arrival", "on_hold"].some((x) => b.includes(x)); });
  const safety = new Map<string, { askedAt: string; source: "timed" | "departure" }>();
  if (open.length) {
    if (meeting.length) { const due = await db.rpc("pickup_safety_prompts_due"); if (due.error && !MISSING.has(due.error.code ?? "")) console.error("[pickup-center] safety prompts", due.error.code, due.error.message); }
    const pending = await Promise.all(open.map((r) => db.rpc("pickup_safety_pending", { _order_id: r.order_id, _user: userId })));
    open.forEach((r, i) => { const d = pending[i]?.data as any; if (d?.asked_at && (d.source === "timed" || d.source === "departure")) safety.set(String(r.order_id), { askedAt: String(d.asked_at), source: d.source }); });
  }
  const counterpartIds = Array.from(new Set(rows.map((r) => (r.orders.buyer_id === userId ? r.orders.seller_id : r.orders.buyer_id)).filter(Boolean)));
  const [names, exits] = await Promise.all([
    counterpartIds.length ? db.from("profiles").select("id,username").in("id", counterpartIds) : Promise.resolve({ data: [] }),
    Promise.all(rows.slice(0, 40).map((r) => safeExitState(db, userId, String(r.order_id)).catch(() => null))),
  ]);
  const nameBy = new Map<string, string>(((names.data ?? []) as any[]).filter((p) => p.username).map((p) => [String(p.id), String(p.username)]));
  const exitBy = new Map<string, SafeExitState>();
  rows.slice(0, 40).forEach((r, i) => { const e = exits[i]; if (e) exitBy.set(String(r.order_id), e); });
  // Per-person progress and the appointment windows, so each screen shows exactly who still has to act.
  const confirmedIds = ((appts.data ?? []) as any[]).filter((a) => a.status === "confirmed").map((a) => String(a.id));
  const [evs, cfg, access] = await Promise.all([
    confirmedIds.length ? db.from("order_pickup_events").select("appointment_id,user_id,kind,id,details").in("appointment_id", confirmedIds).in("kind", ["liveness", "arrival", "departure", "coordination"]).order("id", { ascending: true }) : Promise.resolve({ data: [] }),
    db.from("pickup_protection_settings").select("grace_minutes,coordination_minutes,early_checkin_minutes,address_release_minutes").limit(1),
    confirmedIds.length ? db.from("order_pickup_address_access").select("appointment_id,mode").in("appointment_id", confirmedIds) : Promise.resolve({ data: [] }),
  ]);
  const modeBy = new Map<string, AddressMode>(((access.data ?? []) as any[]).filter((x) => x.mode === "released" || x.mode === "disabled").map((x) => [String(x.appointment_id), x.mode as AddressMode]));
  const live = new Set<string>(); const arrived = new Map<string, boolean>(); const found = new Map<string, boolean>(); const mutualMet = new Set<string>();
  for (const e of (evs.data ?? []) as any[]) {
    const k = `${e.appointment_id}:${e.user_id}`; const action = e.details?.action;
    if (e.kind === "liveness") live.add(k);
    else if (e.kind === "coordination") { if (action === "found" || action === "found_withdrawn") found.set(k, action === "found"); }
    else { arrived.set(k, e.kind === "arrival"); if (e.kind === "arrival" && e.details?.method === "mutual_confirmation") mutualMet.add(String(e.appointment_id)); }
  }
  const st = (cfg.data?.[0] ?? {}) as Record<string, unknown>;
  const mins = (v: unknown, d: number) => (v == null ? d : n(v)) * 60_000;
  const timingOf = (a: any) => {
    const start = Date.parse(String(a.starts_at));
    const close = start + mins(st["grace_minutes"], 15) + (a.coordination_extended_at ? mins(st["coordination_minutes"], 15) : 0);
    return { checkInOpensAt: new Date(start - mins(st["early_checkin_minutes"], 15)).toISOString(), addressOpensAt: new Date(start - mins(st["address_release_minutes"], 10)).toISOString(), codesOpenAt: new Date(start - 5 * 60_000).toISOString(), closesAt: new Date(close).toISOString() };
  };
  const toAppt = (a: any): PickupAppointment => ({ id: String(a.id), startsAt: String(a.starts_at), status: a.status, proposedByMe: a.proposed_by === userId, coordinationExtended: !!a.coordination_extended_at });
  return {
    state,
    pickups: rows.map((r): PickupSummary => {
      const id = String(r.order_id); const role = r.orders.buyer_id === userId ? "buyer" : "seller"; const h = handBy.get(id);
      const mine = ((appts.data ?? []) as any[]).filter((a) => String(a.order_id) === id);
      const confirmed = mine.find((a) => a.status === "confirmed" || a.status === "completed");
      const proposal = mine.find((a) => a.status === "proposed");
      const c = ((cases.data ?? []) as any[]).find((x) => String(x.order_id) === id);
      const openCase: PickupCase | null = c ? { id: String(c.id), kind: c.kind, status: c.status, respondBy: iso(c.respond_by), againstMe: c.against === userId, reportedByMe: c.reported_by === userId, response: c.response ?? null, createdAt: String(c.created_at) } : null;
      const b = blockers.get(id) ?? [];
      return {
        orderId: id, title: r.orders.title || "Item", role,
        merchandiseCents: n(r.merchandise_cents), protectionFeeCents: n(r.protection_fee_cents),
        deadlineAt: String(r.deadline_at), maxDeadlineAt: String(r.max_deadline_at),
        extensionAgreedByMe: !!(role === "buyer" ? r.buyer_extension_at : r.seller_extension_at),
        extensionAgreedByOther: !!(role === "buyer" ? r.seller_extension_at : r.buyer_extension_at),
        holdReason: r.hold_reason ?? null, cancelledAt: iso(r.cancelled_at),
        acceptedAt: iso(h?.accepted_at), pickedUpAt: iso(h?.picked_up_at), codeExpiresAt: iso(h?.code_expires_at),
        appointment: confirmed ? toAppt(confirmed) : null, proposal: proposal ? toAppt(proposal) : null,
        blockers: !h?.accepted_at && blockers.has(id) && !b.includes("buyer_acceptance") ? [...b, "buyer_acceptance"] : b,
        openCase,
        safetyCheck: safety.get(id) ?? null,
        safeExit: exitBy.get(id) ?? null,
        postponedAt: iso(mine.find((a) => a.postponed_at)?.postponed_at),
        counterpartId: String(role === "buyer" ? r.orders.seller_id : r.orders.buyer_id),
        counterpart: nameBy.get(String(role === "buyer" ? r.orders.seller_id : r.orders.buyer_id)) ?? null,
        timing: confirmed?.status === "confirmed" ? timingOf(confirmed) : null,
        addressMode: confirmed?.status === "confirmed" ? modeBy.get(String(confirmed.id)) ?? "automatic" : null,
        progress: confirmed?.status === "confirmed" ? (() => {
          const other = String(role === "buyer" ? r.orders.seller_id : r.orders.buyer_id);
          return { myLive: live.has(`${confirmed.id}:${userId}`), otherLive: live.has(`${confirmed.id}:${other}`), myArrived: arrived.get(`${confirmed.id}:${userId}`) === true, otherArrived: arrived.get(`${confirmed.id}:${other}`) === true, myFound: found.get(`${confirmed.id}:${userId}`) === true, otherFound: found.get(`${confirmed.id}:${other}`) === true, metByMutualConfirmation: mutualMet.has(String(confirmed.id)) };
        })() : null,
      };
    }),
  };
}

export type Place = { latitude: number; longitude: number; address: string };
export const proposeAppointment = (db: Db, userId: string, orderId: string, startsAt: string, place: Place | null) =>
  act(db, "pickup_propose_appointment", { _order_id: orderId, _user: userId, _starts_at: startsAt, _lat: place?.latitude ?? null, _lng: place?.longitude ?? null, _address: place?.address ?? null });
export const answerAppointment = (db: Db, userId: string, appointmentId: string, accept: boolean, place: Place | null) =>
  act(db, "pickup_answer_appointment", { _appointment: appointmentId, _user: userId, _accept: accept, _lat: place?.latitude ?? null, _lng: place?.longitude ?? null, _address: place?.address ?? null });
export const readyEarly = (db: Db, userId: string, orderId: string) => act(db, "pickup_ready_early", { _order_id: orderId, _user: userId });
/** "I've found the buyer/seller": recorded per person; arrival is recorded for both only once both confirm. */
export async function mutualFind(db: Db, userId: string, orderId: string, confirm: boolean): Promise<MutualFindResult> {
  const { data, error } = await db.rpc("pickup_mutual_find", { _order_id: orderId, _user: userId, _confirm: confirm });
  if (error) return refusal(error);
  const d = (data ?? {}) as any;
  if (d.ok !== true) return { ok: false, unavailable: false, error: MUTUAL_FIND_REASONS[String(d.reason)] ?? "This can't be confirmed right now." };
  return { ok: true, state: d.state === "met" ? "met" : d.state === "waiting" ? "waiting" : "none" };
}
export const postponeAppointment = (db: Db, userId: string, orderId: string) => act(db, "pickup_postpone_appointment", { _order_id: orderId, _user: userId });
export const agreeExtension = (db: Db, userId: string, orderId: string) => act(db, "pickup_agree_extension", { _order_id: orderId, _user: userId });
export const coordinationExtend = (db: Db, userId: string, orderId: string) => act(db, "pickup_coordination_extend", { _order_id: orderId, _user: userId });
export const acceptItem = (db: Db, userId: string, orderId: string) => act(db, "pickup_accept_item", { _order_id: orderId, _buyer: userId });
export const rejectItem = (db: Db, userId: string, orderId: string, reason: string, statement: string) => act(db, "pickup_reject_item", { _order_id: orderId, _buyer: userId, _reason: reason, _statement: statement });
/** Pauses the pickup and also opens a Safe Exit incident for staff (when an appointment exists). */
export async function reportUnsafe(db: Db, userId: string, orderId: string, note: string | null): Promise<ActionResult> {
  const r = await act(db, "pickup_report_unsafe", { _order_id: orderId, _user: userId, _note: note });
  const inc = await db.rpc("safe_exit_report", { _order: orderId, _user: userId, _kind: "unsafe", _note: note });
  if (!r.ok && inc.error) return r;
  return { ok: true };
}
/** One of the six safety check-in answers. "I feel unsafe" starts the emergency pause; no answer ever assigns fault. */
export async function safetyAnswer(db: Db, userId: string, orderId: string, answer: SafetyAnswer, note: string | null): Promise<SafetyAnswerResult> {
  const { data, error } = await db.rpc("pickup_safety_answer", { _order_id: orderId, _user: userId, _answer: answer, _note: note });
  if (error) return refusal(error);
  const d = (data ?? {}) as any;
  const next = ["handover", "inspection", "coordination", "emergency"].includes(d.next) ? d.next : "none";
  return { ok: true, next, extended: d.extension ? d.extension.ok === true : null };
}
export const reportNoShow = (db: Db, userId: string, orderId: string) => act(db, "pickup_report_no_show", { _order_id: orderId, _reporter: userId });
export const respondCase = (db: Db, userId: string, caseId: string, response: string) => act(db, "pickup_respond_case", { _case: caseId, _user: userId, _response: response });

/** The seller releases the address, turns access off, or returns to automatic release. The database checks the seller, the buyer's selfie and the pickup state. */
export const setAddressAccess = (db: Db, userId: string, orderId: string, mode: AddressMode) => act(db, "pickup_address_access_set", { _order_id: orderId, _user: userId, _mode: mode });

/** The exact meeting place, only inside the window the database allows; every view is recorded there. */
export async function meetingAddress(db: Db, userId: string, orderId: string): Promise<AddressResult> {
  const { data, error } = await db.rpc("pickup_meeting_address", { _order_id: orderId, _user: userId });
  if (error) return refusal(error);
  const d = (data ?? {}) as any;
  if (d.available !== true) return { ok: true, available: false, reason: String(d.reason ?? "closed") };
  return { ok: true, available: true, address: d.address ?? null, latitude: d.latitude ?? null, longitude: d.longitude ?? null, startsAt: String(d.starts_at) };
}

export type Reading = { latitude: number; longitude: number; accuracyM: number; readingAt: string };
async function locate(db: Db, fn: "pickup_check_in" | "pickup_location_update", userId: string, orderId: string, r: Reading): Promise<CheckInResult> {
  const { data, error } = await db.rpc(fn, { _order_id: orderId, _user: userId, _lat: r.latitude, _lng: r.longitude, _accuracy_m: r.accuracyM, _reading_at: r.readingAt });
  if (error) return refusal(error);
  const d = (data ?? {}) as any;
  return { ok: true, arrived: d.ok === true, reason: d.ok === true ? null : String(d.reason ?? "too_far"), distanceFt: d.distance_ft == null ? null : n(d.distance_ft) };
}
/** Arrival needs both personal Safe Exit codes first, so nobody meets without a way to confirm a safe departure. */
export async function checkIn(db: Db, userId: string, orderId: string, r: Reading): Promise<CheckInResult> {
  const ready = await db.rpc("safe_exit_codes_ready", { _order: orderId });
  if (ready.error || ready.data !== true) return { ok: false, unavailable: false, error: "Both people must create their PullBid Safe Exit code before checking in. You can prepare the codes as soon as your appointment is confirmed." };
  return locate(db, "pickup_check_in", userId, orderId, r);
}
export const locationUpdate = (db: Db, userId: string, orderId: string, r: Reading) => locate(db, "pickup_location_update", userId, orderId, r);

export async function readWallet(db: Db, userId: string): Promise<WalletView> {
  const state = await programmeState(db);
  const empty: WalletView = { state, availableCents: 0, reservedCents: 0, creditedCents: 0, redeemedCents: 0, restoredCents: 0, autoApply: false, entries: [] };
  if (!state.installed) return empty;
  const [bal, led, pref] = await Promise.all([
    db.rpc("compensation_balance", { _user: userId }),
    db.from("compensation_ledger").select("id,kind,available_delta,reserved_delta,source_type,source_id,created_at").eq("user_id", userId).order("id", { ascending: false }).limit(100),
    db.from("compensation_prefs").select("auto_apply").eq("user_id", userId).limit(1),
  ]);
  if (bal.error) { console.error("[pickup-center] wallet", bal.error.code, bal.error.message); return empty; }
  const b = (Array.isArray(bal.data) ? bal.data[0] : bal.data) ?? {};
  return {
    state, availableCents: n(b.available_cents), reservedCents: n(b.reserved_cents), creditedCents: n(b.credited_cents), redeemedCents: n(b.redeemed_cents), restoredCents: n(b.restored_cents),
    autoApply: pref.data?.[0]?.auto_apply === true,
    entries: ((led.data ?? []) as any[]).map((e) => ({ id: n(e.id), kind: e.kind, availableCents: n(e.available_delta), reservedCents: n(e.reserved_delta), sourceType: String(e.source_type), sourceId: e.source_id ?? null, createdAt: String(e.created_at) })),
  };
}
export async function setWalletAutoApply(db: Db, userId: string, on: boolean): Promise<ActionResult> {
  const { error } = await db.from("compensation_prefs").upsert({ user_id: userId, auto_apply: on, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  return error ? refusal(error) : { ok: true };
}

export async function readSellerDebt(db: Db, sellerId: string): Promise<SellerDebtView> {
  const state = await programmeState(db);
  const empty: SellerDebtView = { fee: null, state, owedCents: 0, assessedCents: 0, recoveredCents: 0, withdrawalsLocked: false, debts: [], recoveries: [] };
  if (!state.installed) return empty;
  const [debts, recs, allowed, feeRes] = await Promise.all([
    db.from("seller_debts").select("id,kind,amount_cents,recovered_cents,note,order_id,created_at").eq("seller_id", sellerId).order("created_at", { ascending: false }).limit(200),
    db.from("seller_debt_recoveries").select("id,debt_id,amount_cents,source_order_id,created_at").eq("seller_id", sellerId).order("id", { ascending: false }).limit(200),
    db.rpc("seller_withdrawal_allowed", { _seller: sellerId }),
    db.rpc("pickup_seller_fee_status", { _seller: sellerId }),
  ]);
  const f = feeRes.error ? null : (feeRes.data as any);
  if (debts.error) { console.error("[pickup-center] debt", debts.error.code, debts.error.message); return empty; }
  const rows = ((debts.data ?? []) as any[]).map((d) => ({ id: String(d.id), kind: String(d.kind), amountCents: n(d.amount_cents), recoveredCents: n(d.recovered_cents), note: d.note ?? null, orderId: d.order_id ?? null, createdAt: String(d.created_at) }));
  const assessed = rows.reduce((s, d) => s + d.amountCents, 0); const recovered = rows.reduce((s, d) => s + d.recoveredCents, 0);
  return {
    fee: f ? { feeCents: n(f.fee_cents), thresholdCents: n(f.threshold_cents), qualifyingCents: n(f.qualifying_cents), assessed: f.assessed === true, assessedAt: f.assessed_at ?? null, recoveredCents: n(f.recovered_cents) } : null,
    state, owedCents: assessed - recovered, assessedCents: assessed, recoveredCents: recovered, withdrawalsLocked: allowed.data === false, debts: rows,
    recoveries: ((recs.data ?? []) as any[]).map((r) => ({ id: n(r.id), debtId: String(r.debt_id), amountCents: n(r.amount_cents), sourceOrderId: r.source_order_id ?? null, createdAt: String(r.created_at) })),
  };
}

/** Owner and Admins: the protection queue. The caller's role is checked here on every request. */
export async function staffOverview(db: Db, actorId: string): Promise<StaffOverview> {
  await assertPickupStaff(db, actorId);
  const state = await programmeState(db);
  const empty: StaffOverview = { state, cases: [], penalties: [], holds: [], strikes: [], suspensions: [], appointments: [], events: [] };
  if (!state.installed) return empty;
  const [cases, pens, holds, strikes, susp, appts, events] = await Promise.all([
    db.from("order_pickup_cases").select("id,order_id,kind,status,reported_by,against,reason,statement,response,respond_by,decided_at,decision_reason,created_at,order_pickup_details!inner(orders!inner(title))").order("created_at", { ascending: false }).limit(200),
    db.from("pickup_penalties").select("*").order("created_at", { ascending: false }).limit(200),
    db.from("order_pickup_details").select("order_id,hold_reason,held_at,merchandise_cents,orders!inner(title)").not("hold_reason", "is", null).order("held_at", { ascending: false }).limit(200),
    db.from("pickup_strikes").select("id,user_id,reason,voided_at,created_at").order("created_at", { ascending: false }).limit(200),
    db.from("pickup_suspensions").select("user_id,suspended_at,strike_count,reviewed_at,lifted_at,review_note").order("suspended_at", { ascending: false }).limit(200),
    db.from("order_pickup_appointments").select("id,order_id,starts_at,status,order_pickup_details!inner(orders!inner(title,buyer_id,seller_id))").in("status", ["proposed", "confirmed"]).order("starts_at", { ascending: true }).limit(200),
    db.from("order_pickup_events").select("id,order_id,user_id,kind,distance_ft,created_at").order("id", { ascending: false }).limit(150),
  ]);
  for (const r of [cases, pens, holds, strikes, susp, appts, events]) if (r.error) console.error("[pickup-center] staff", r.error.code, r.error.message);
  return {
    state,
    cases: ((cases.data ?? []) as any[]).map((c) => ({ id: String(c.id), orderId: String(c.order_id), title: c.order_pickup_details?.orders?.title || "Item", kind: c.kind, status: c.status, reportedBy: String(c.reported_by), against: c.against ?? null, reason: c.reason ?? null, statement: c.statement ?? null, response: c.response ?? null, respondBy: iso(c.respond_by), decidedAt: iso(c.decided_at), decisionReason: c.decision_reason ?? null, createdAt: String(c.created_at) })),
    penalties: ((pens.data ?? []) as any[]).map((p) => ({ id: String(p.id), orderId: String(p.order_id), responsible: p.responsible, responsibleId: String(p.responsible_id), affectedId: String(p.affected_id), merchandiseCents: n(p.merchandise_cents), penaltyCents: n(p.penalty_cents), feeOffsetCents: n(p.fee_offset_cents), refundMerchandiseCents: n(p.refund_merchandise_cents), collectedCents: n(p.collected_cents), compensatedCents: n(p.compensated_cents), revenueCents: n(p.revenue_cents), createdAt: String(p.created_at) })),
    holds: ((holds.data ?? []) as any[]).map((h) => ({ orderId: String(h.order_id), title: h.orders?.title || "Item", reason: String(h.hold_reason), heldAt: iso(h.held_at), merchandiseCents: n(h.merchandise_cents) })),
    strikes: ((strikes.data ?? []) as any[]).map((s) => ({ id: String(s.id), userId: String(s.user_id), reason: String(s.reason), voided: !!s.voided_at, createdAt: String(s.created_at) })),
    suspensions: ((susp.data ?? []) as any[]).map((s) => ({ userId: String(s.user_id), suspendedAt: String(s.suspended_at), strikeCount: n(s.strike_count), reviewedAt: iso(s.reviewed_at), liftedAt: iso(s.lifted_at), reviewNote: s.review_note ?? null })),
    appointments: ((appts.data ?? []) as any[]).map((a) => { const o = a.order_pickup_details?.orders; return { id: String(a.id), orderId: String(a.order_id), startsAt: String(a.starts_at), status: String(a.status), title: o?.title || "Item", buyerId: o?.buyer_id ? String(o.buyer_id) : null, sellerId: o?.seller_id ? String(o.seller_id) : null }; }),
    events: ((events.data ?? []) as any[]).map((e) => ({ id: n(e.id), orderId: String(e.order_id), userId: e.user_id ?? null, kind: String(e.kind), distanceFt: e.distance_ft == null ? null : n(e.distance_ft), createdAt: String(e.created_at) })),
  };
}
export async function decideCase(db: Db, actorId: string, caseId: string, decision: "confirmed" | "dismissed", reason: string): Promise<ActionResult> {
  await assertPickupStaff(db, actorId);
  return act(db, "pickup_decide_case", { _case: caseId, _actor: actorId, _decision: decision, _reason: reason });
}
export async function reviewSuspension(db: Db, actorId: string, userId: string, lift: boolean, note: string): Promise<ActionResult> {
  await assertPickupStaff(db, actorId);
  return act(db, "pickup_review_suspension", { _actor: actorId, _user: userId, _lift: lift, _note: note });
}

/** Owner only: the Verification Fund, liabilities, debts and the adjustable settings. */
export async function ownerFinance(db: Db, actorId: string): Promise<OwnerFinanceView> {
  await assertPickupOwner(db, actorId);
  const state = await programmeState(db);
  const empty: OwnerFinanceView = { state, fund: {}, fundEntries: [], totals: {}, debtByKind: {}, settings: {}, settingsHistory: [] };
  if (!state.installed) return empty;
  const [fund, led, totals, settings, hist] = await Promise.all([
    db.rpc("verification_fund_summary"), db.from("verification_fund_ledger").select("id,kind,amount_cents,order_id,user_id,note,created_at").order("id", { ascending: false }).limit(300),
    db.rpc("pickup_finance_overview"), db.from("pickup_protection_settings").select("*").limit(1),
    db.from("pickup_protection_settings_history").select("id,reason,before,after,created_at").order("id", { ascending: false }).limit(50),
  ]);
  for (const r of [fund, led, totals, settings, hist]) if (r.error) console.error("[pickup-center] owner", r.error.code, r.error.message);
  const t = (totals.data ?? {}) as Record<string, any>;
  const { debt_by_kind: byKind, ...flat } = t;
  const s = { ...((settings.data?.[0] ?? {}) as Record<string, any>) }; delete s["id"]; delete s["updated_by"];
  return {
    state,
    fund: Object.fromEntries(Object.entries((fund.data ?? {}) as Record<string, unknown>).map(([k, v]) => [k, n(v)])),
    fundEntries: ((led.data ?? []) as any[]).map((e) => ({ id: n(e.id), kind: String(e.kind), amountCents: n(e.amount_cents), orderId: e.order_id ?? null, userId: e.user_id ?? null, note: e.note ?? null, createdAt: String(e.created_at) })),
    totals: Object.fromEntries(Object.entries(flat).map(([k, v]) => [k, n(v)])),
    debtByKind: Object.fromEntries(Object.entries((byKind ?? {}) as Record<string, any>).map(([k, v]) => [k, { assessedCents: n(v?.assessed_cents), recoveredCents: n(v?.recovered_cents) }])),
    settings: s,
    settingsHistory: ((hist.data ?? []) as any[]).map((h) => ({ id: n(h.id), reason: String(h.reason), createdAt: String(h.created_at), changed: Object.keys(h.after ?? {}).filter((k) => !["updated_at", "updated_by"].includes(k) && JSON.stringify(h.after[k]) !== JSON.stringify(h.before?.[k])) })),
  };
}
export async function ownerSetSettings(db: Db, actorId: string, patch: Record<string, number | boolean>, reason: string): Promise<ActionResult> {
  await assertPickupOwner(db, actorId);
  return act(db, "set_pickup_protection_settings", { _actor: actorId, _patch: patch, _reason: reason });
}
export async function ownerRecordFundOutflow(db: Db, actorId: string, kind: "provider_expense" | "owner_withdrawal", cents: number, note: string, key: string): Promise<ActionResult> {
  await assertPickupOwner(db, actorId);
  return act(db, "verification_fund_record_outflow", { _actor: actorId, _kind: kind, _cents: cents, _note: note, _key: key });
}
