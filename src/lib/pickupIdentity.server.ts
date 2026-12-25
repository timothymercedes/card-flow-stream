// Local Pickup government ID check (one-time, reused until the document expires or staff ask again), run by the ID check
// provider on its own page. PullBid Live receives only the result, the provider's reference and the document's expiry
// date: never the document, its number or the selfie. Every decision is taken by a database step
// (release-candidates/local-pickup-live-payments); this file only talks to the provider between those steps.
// A real check is billed to PullBid Live when the member finishes it, so one is started only where the Owner opened them.
import type Stripe from "stripe";
import { documentExpiry, idRetryReason, type IdCheckState, type PickupEnv } from "./pickupRelease";

type Db = any;
export type IdCheckView = { ok: true; state: IdCheckState; reason: string | null; url: string | null } | { ok: false; error: string };
type Session = Pick<Stripe.Identity.VerificationSession, "id" | "status" | "livemode" | "url" | "metadata" | "last_error" | "last_verification_report">;
/** The few provider calls this flow uses (the payment client satisfies it). */
export interface IdProvider { identity: { verificationSessions: {
  create(p: Stripe.Identity.VerificationSessionCreateParams, o: { idempotencyKey: string }): Promise<Session>;
  retrieve(id: string, p: { expand: string[] }): Promise<Session>;
} } }

const START_FAILED = "The ID check couldn't be started. Please try again. Nothing was charged to you.";
const mine = (s: Session, env: PickupEnv, userId: string, checkId: string) =>
  s.livemode === (env === "live") && s.metadata?.["user_id"] === userId && s.metadata?.["pickup_identity_check"] === checkId;

async function valid(db: Db, userId: string): Promise<boolean> {
  const r = await db.rpc("pickup_identity_valid", { _user: userId });
  return !r.error && r.data === true;
}
async function finish(db: Db, reference: string, outcome: "verified" | "failed" | "cancelled", expires: string | null, code: string | null) {
  const r = await db.rpc("pickup_identity_check_finish", { _reference: reference, _outcome: outcome, _document_expires_on: expires, _failure_code: code });
  if (r.error) throw new Error(`ID check result not recorded: ${r.error.code ?? ""} ${r.error.message ?? ""}`);
  return r.data as { status: string; valid?: boolean };
}

/** Reads the provider's answer for one started check and records it once. */
async function settle(db: Db, stripe: IdProvider, env: PickupEnv, row: { id: string; user_id: string; reference: string }): Promise<{ state: IdCheckState; reason: string | null; url: string | null }> {
  const s = await stripe.identity.verificationSessions.retrieve(row.reference, { expand: ["last_verification_report"] });
  if (!mine(s, env, row.user_id, row.id)) throw new Error("ID check does not belong to this member");
  if (s.status === "verified") {
    const report = typeof s.last_verification_report === "object" ? s.last_verification_report : null;
    const done = await finish(db, row.reference, "verified", documentExpiry(report?.document?.expiration_date), null);
    return done.status === "verified" ? { state: "verified", reason: null, url: null } : { state: "retry", reason: idRetryReason("document_expired"), url: null };
  }
  if (s.status === "processing") return { state: "processing", reason: null, url: null };
  if (s.status === "canceled") { await finish(db, row.reference, "cancelled", null, "cancelled"); return { state: "none", reason: null, url: null }; }
  const code = s.last_error?.code ?? null;
  if (code) { await finish(db, row.reference, "failed", null, code); return { state: "retry", reason: idRetryReason(code), url: null }; }
  return { state: "open", reason: null, url: s.url ?? null };
}

async function latest(db: Db, userId: string, env: PickupEnv) {
  const r = await db.from("pickup_identity_checks").select("id,user_id,reference,status,failure_code").eq("user_id", userId).eq("environment", env).order("started_at", { ascending: false }).limit(1).maybeSingle();
  return r.error ? null : (r.data as { id: string; user_id: string; reference: string | null; status: string; failure_code: string | null } | null);
}

/** Where the member's ID check stands. Never starts a check and never costs anything. */
export async function identityCheckState(db: Db, stripe: IdProvider | null, env: PickupEnv, userId: string): Promise<IdCheckView> {
  if (await valid(db, userId)) return { ok: true, state: "verified", reason: null, url: null };
  const row = await latest(db, userId, env);
  if (!row) return { ok: true, state: "none", reason: null, url: null };
  if (row.status === "failed") return { ok: true, state: "retry", reason: idRetryReason(row.failure_code), url: null };
  if (row.status !== "started" || !row.reference || !stripe) return { ok: true, state: "none", reason: null, url: null };
  try { return { ok: true, ...(await settle(db, stripe, env, { ...row, reference: row.reference })) }; }
  catch (e) { console.error("[pickup-id] check", (e as Error).message); return { ok: false, error: "The ID check result couldn't be read yet. Trying again shortly." }; }
}

/** Starts (or continues) the member's ID check and answers the provider's page to open. */
export async function startIdentityCheck(db: Db, stripe: IdProvider, env: PickupEnv, p: { userId: string; returnUrl: string }): Promise<IdCheckView> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const started = await db.rpc("pickup_identity_check_start", { _user: p.userId, _environment: env });
    if (started.error) {
      const m = String(started.error.message ?? "");
      if (m.includes("PICKUP_ID_ALREADY_VERIFIED")) return { ok: true, state: "verified", reason: null, url: null };
      if (m.includes("PICKUP_ID_CHECK_LIMIT")) return { ok: true, state: "limit", reason: "You've reached the number of ID checks allowed in 30 days. Contact support and a staff member will help you.", url: null };
      if (m.includes("PICKUP_ID_CHECKS_CLOSED") || ["PGRST202", "42883", "42501"].includes(started.error.code ?? "")) return { ok: true, state: "closed", reason: null, url: null };
      console.error("[pickup-id] start", started.error.code, m);
      return { ok: false, error: START_FAILED };
    }
    const row = started.data as { check_id: string; reference: string | null };
    try {
      if (row.reference) {
        const now = await settle(db, stripe, env, { id: row.check_id, user_id: p.userId, reference: row.reference });
        // A check that ended without a result (cancelled at the provider) is closed; go round once more for a fresh one.
        if (now.state === "none") continue;
        return { ok: true, ...now };
      }
      const s = await stripe.identity.verificationSessions.create({
        type: "document", options: { document: { require_live_capture: true, require_matching_selfie: true } },
        metadata: { user_id: p.userId, pickup_identity_check: row.check_id, purpose: "local_pickup_id" }, return_url: p.returnUrl,
      }, { idempotencyKey: `pickup_id_${row.check_id}` });
      if (s.livemode !== (env === "live") || !s.url) return { ok: false, error: START_FAILED };
      const attached = await db.rpc("pickup_identity_check_attach", { _check: row.check_id, _reference: s.id });
      if (attached.error) { console.error("[pickup-id] attach", attached.error.message); return { ok: false, error: START_FAILED }; }
      return { ok: true, state: "open", reason: null, url: s.url };
    } catch (e) { console.error("[pickup-id] start", (e as Error).message); return { ok: false, error: START_FAILED }; }
  }
  return { ok: false, error: START_FAILED };
}

/** Server-run recovery (never a browser): record results for checks whose member did not come back to the page. */
export async function recoverIdentityChecks(db: Db, stripe: IdProvider, env: PickupEnv, limit = 25): Promise<{ checked: number; recorded: number; failed: number }> {
  const out = { checked: 0, recorded: 0, failed: 0 };
  const { data, error } = await db.from("pickup_identity_checks").select("id,user_id,reference").eq("environment", env).eq("status", "started").not("reference", "is", null)
    .lt("started_at", new Date(Date.now() - 2 * 60_000).toISOString()).order("started_at", { ascending: true }).limit(limit);
  if (error) return out;
  for (const row of (data ?? []) as { id: string; user_id: string; reference: string }[]) {
    out.checked++;
    try { const r = await settle(db, stripe, env, row); if (r.state === "verified" || r.state === "retry") out.recorded++; }
    catch (e) { out.failed++; console.error("[pickup-id] recovery", (e as Error).message); }
  }
  return out;
}
