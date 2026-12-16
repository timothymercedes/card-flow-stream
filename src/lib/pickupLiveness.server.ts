// Local Pickup live check: Stripe Identity selfie check (Test Mode only), shown in Stripe's own in-page window.
// A result counts only after this server reads Stripe's "verified" status for a session it created for exactly this
// member, order and confirmed appointment. PullBid Live never receives or stores the ID photos or the selfie.
import type Stripe from "stripe";
type Db = any;
export type LivenessStart = { ok: true; clientSecret: string; url: string } | { ok: false; error: string };
export type LivenessState = "none" | "processing" | "verified" | "retry";
export type LivenessCheck = { ok: true; state: LivenessState; reason: string | null } | { ok: false; error: string };

const START_FAILED = "The live check couldn't be started. Please try again.";
/** Stripe's reasons for asking again, in plain words. Unknown codes get one general line. */
const RETRY_REASONS: Record<string, string> = {
  consent_declined: "You declined Stripe's consent screen, so nothing was checked.",
  selfie_face_mismatch: "The selfie didn't match the photo on your ID.",
  selfie_unverified_other: "The selfie couldn't be checked.",
  selfie_manipulated: "The selfie couldn't be accepted.",
  selfie_document_missing_photo: "Your ID's photo couldn't be read.",
  document_expired: "That ID has expired. Use a current ID.",
  document_unverified_other: "Your ID couldn't be read clearly.",
  document_type_not_supported: "That type of ID isn't supported.",
  under_supported_age: "The live check couldn't be completed for this ID.",
  country_not_supported: "IDs from that country aren't supported.",
};

async function currentAppointment(db: Db, orderId: string, userId: string): Promise<{ id: string; confirmedAt: string | null } | null> {
  const o = await db.from("orders").select("buyer_id,seller_id").eq("id", orderId).maybeSingle();
  if (!o.data || ![o.data.buyer_id, o.data.seller_id].includes(userId)) return null;
  const a = await db.from("order_pickup_appointments").select("id,confirmed_at").eq("order_id", orderId).eq("status", "confirmed").maybeSingle();
  return a.data?.id ? { id: String(a.data.id), confirmedAt: a.data.confirmed_at ? String(a.data.confirmed_at) : null } : null;
}
async function lapsed(db: Db, appointmentId: string): Promise<boolean> {
  const r = await db.rpc("pickup_appointment_lapsed", { _appointment: appointmentId });
  return r.data === true;
}
const mineFor = (s: Stripe.Identity.VerificationSession, orderId: string, userId: string, appt: string) =>
  !s.livemode && s.metadata?.["pickup_order_id"] === orderId && s.metadata?.["user_id"] === userId && s.metadata?.["appointment_id"] === appt;

export async function startLiveness(db: Db, stripe: Stripe, p: { orderId: string; userId: string; returnUrl: string; attempt: string }): Promise<LivenessStart> {
  const appt = await currentAppointment(db, p.orderId, p.userId);
  if (!appt) return { ok: false, error: "Agree on an appointment first." };
  if (await lapsed(db, appt.id)) return { ok: false, error: "This appointment has expired. Agree on a new time first." };
  try {
    const vs = await stripe.identity.verificationSessions.create({
      type: "document", options: { document: { require_live_capture: true, require_matching_selfie: true } },
      metadata: { pickup_order_id: p.orderId, user_id: p.userId, appointment_id: appt.id }, return_url: p.returnUrl,
    }, { idempotencyKey: `pickup_live_${appt.id}_${p.userId}_${p.attempt}` });
    if (vs.livemode || !vs.client_secret || !vs.url) return { ok: false, error: START_FAILED };
    return { ok: true, clientSecret: vs.client_secret, url: vs.url };
  } catch (e) { console.error("[pickup-liveness] start", (e as Error).message); return { ok: false, error: START_FAILED }; }
}

/** Reads Stripe's result for this member's sessions on the current appointment and records a pass once. */
export async function checkLiveness(db: Db, stripe: Stripe, p: { orderId: string; userId: string }): Promise<LivenessCheck> {
  const appt = await currentAppointment(db, p.orderId, p.userId);
  if (!appt) return { ok: false, error: "Agree on an appointment first." };
  const since = appt.confirmedAt ? Math.floor(Date.parse(appt.confirmedAt) / 1000) - 600 : undefined;
  let sessions: Stripe.Identity.VerificationSession[];
  try {
    const list = await stripe.identity.verificationSessions.list({ limit: 100, ...(since ? { created: { gte: since } } : {}) });
    sessions = list.data.filter((s) => mineFor(s, p.orderId, p.userId, appt.id)).sort((a, b) => b.created - a.created);
  } catch (e) { console.error("[pickup-liveness] check", (e as Error).message); return { ok: false, error: "Stripe couldn't be reached. Trying again shortly." }; }
  const passed = sessions.find((s) => s.status === "verified");
  if (passed) {
    const r = await db.rpc("pickup_record_liveness", { _order_id: p.orderId, _user: p.userId, _provider: "stripe_identity_test", _reference: passed.id });
    if (r.error) { console.error("[pickup-liveness] record", r.error.message); return { ok: false, error: "The live check passed but couldn't be saved. Trying again shortly." }; }
    return { ok: true, state: "verified", reason: null };
  }
  const latest = sessions[0];
  if (!latest) return { ok: true, state: "none", reason: null };
  if (latest.status === "processing") return { ok: true, state: "processing", reason: null };
  const code = latest.last_error?.code ?? null;
  if (latest.status === "requires_input" && code) return { ok: true, state: "retry", reason: RETRY_REASONS[code] ?? "Stripe couldn't complete the check." };
  return { ok: true, state: "none", reason: null };
}
