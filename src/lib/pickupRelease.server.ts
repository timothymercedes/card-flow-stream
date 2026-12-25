/**
 * Real Local Pickup payments and real (billed) ID checks are opened and closed by the Owner in the database
 * (release-candidates/local-pickup-live-payments). The server only reads the switches. Anything but a clear "yes"
 * is "no": a missing step, an error or an unknown answer keeps them closed, and nothing falls back to test mode.
 */
import { pickupGate, pickupSettleHere, type PickupEnv } from "./pickupRelease";
import { teamTestBackend } from "./teamTestEnvironment";

type Db = { rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }> };
async function yes(db: Db, fn: string): Promise<boolean> {
  try { const { data, error } = await db.rpc(fn); return !error && data === true; } catch { return false; }
}
export const pickupLiveReleased = (db: Db) => yes(db, "pickup_live_payments_enabled");
export const pickupIdChecksReleased = (db: Db) => yes(db, "pickup_paid_id_checks_enabled");

async function modeHere(): Promise<"test" | "live" | null> {
  const { currentPaymentMode } = await import("./paymentClients.server");
  // No request address (a rehearsal script): only the separate test backend counts, as test. Never real.
  try { return currentPaymentMode(); } catch { return teamTestBackend(process.env) ? "test" : null; }
}
type Status = { environment: PickupEnv; open: boolean } | { environment: null; open: false };
/** The payment account Local Pickup uses at the address of this request, and whether a checkout may start there. */
export async function pickupCheckoutStatus(db: Db): Promise<Status> {
  const mode = await modeHere();
  if (!mode) return { environment: null, open: false };
  return pickupGate(mode, { released: mode === "live" ? await pickupLiveReleased(db) : false, testBackend: teamTestBackend(process.env) });
}
/** The same for ID checks: a real (billed) check only on the published site once the Owner opened it. */
export async function pickupIdCheckStatus(db: Db): Promise<Status> {
  const mode = await modeHere();
  if (!mode) return { environment: null, open: false };
  return pickupGate(mode, { released: mode === "live" ? await pickupIdChecksReleased(db) : false, testBackend: teamTestBackend(process.env) });
}
/** May a new checkout of this kind start for this request? */
export async function pickupStartOpen(db: Db, environment: PickupEnv): Promise<boolean> {
  const s = await pickupCheckoutStatus(db);
  return s.open && s.environment === environment;
}
/** May a payment of this kind that was already made be settled or refunded here? Independent of the Owner's switch. */
export async function pickupSettleOpen(environment: PickupEnv): Promise<boolean> {
  return pickupSettleHere(environment, { liveSite: (await modeHere()) === "live", testBackend: teamTestBackend(process.env) });
}
