// Server-only: the identity check before anything that can change where a seller's money goes.
import { authenticatorSetUpSafely, twoStepFresh, TWO_STEP_SETUP_REAUTH_MESSAGE, TWO_STEP_STALE_MESSAGE } from "./twoStepFresh";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = any;
type Factor = { factor_type?: string; status?: string; created_at?: string };
/** Newest verified authenticator on the account, in seconds; null when the account could not be read (the caller refuses). */
export async function newestAuthenticatorAt(admin: Admin, userId: string): Promise<number | null> {
  try {
    const { data, error } = await admin.auth.admin.getUserById(userId);
    if (error || !data?.user) return null;
    const times = ((data.user.factors ?? []) as Factor[]).filter((f) => f.factor_type === "totp" && f.status === "verified").map((f) => Date.parse(String(f.created_at)) / 1000).filter((t) => Number.isFinite(t));
    return times.length ? Math.max(...times) : null;
  } catch { return null; }
}
/**
 * Refuses unless (1) an authenticator code was entered in the last 15 minutes and (2) every authenticator on the
 * account was set up safely (before this sign-in, or right after signing in). Fails closed when it cannot tell.
 */
export async function assertPayoutStepUp(claims: unknown, userId: string, admin: Admin): Promise<void> {
  if (!twoStepFresh(claims as never)) throw new Error(TWO_STEP_STALE_MESSAGE);
  const newest = await newestAuthenticatorAt(admin, userId);
  if (newest == null) throw new Error(TWO_STEP_STALE_MESSAGE);
  if (!authenticatorSetUpSafely(claims as never, newest)) throw new Error(TWO_STEP_SETUP_REAUTH_MESSAGE);
}
