// Account deactivation, server side. Both steps run only after the member's identity is confirmed here, and
// only through the service-only database steps, so a browser can never deactivate or reactivate an account.
import { DEACTIVATION_TEXT, identityCheckKind, knownBlockers, recentSignIn, type DeactivationResult, type DeactivationStatus, type IdentityCheck } from "./accountDeactivation";

type Admin = any;
export type DeactivationDeps = { admin: Admin; checkPassword: (email: string, password: string) => Promise<boolean>; now?: () => number };
const MISSING = new Set(["PGRST202", "PGRST205", "42P01", "42883"]);
const missing = (error: { code?: string } | null | undefined) => !!error && MISSING.has(error.code ?? "");

async function identity(admin: Admin, userId: string): Promise<{ email: string | null; kind: IdentityCheck; lastSignInAt: string | null } | null> {
  const { data, error } = await admin.auth.admin.getUserById(userId);
  const user = data?.user;
  if (error || !user) return null;
  const listed = user.app_metadata?.["providers"];
  const providers: unknown[] = Array.isArray(listed) ? listed : (user.identities ?? []).map((i: { provider?: string }) => i.provider);
  return { email: user.email ?? null, kind: identityCheckKind(providers), lastSignInAt: user.last_sign_in_at ?? null };
}

/** Null when the member proved it is them; otherwise the sentence to show. */
export async function confirmIdentity(deps: DeactivationDeps, userId: string, password: string | undefined): Promise<string | null> {
  const who = await identity(deps.admin, userId);
  if (!who) return DEACTIVATION_TEXT.failed;
  if (who.kind === "password") {
    if (!who.email || !password) return DEACTIVATION_TEXT.wrongPassword;
    return (await deps.checkPassword(who.email, password)) ? null : DEACTIVATION_TEXT.wrongPassword;
  }
  return recentSignIn(who.lastSignInAt, (deps.now ?? Date.now)()) ? null : DEACTIVATION_TEXT.signInAgain;
}

export async function readDeactivation(deps: DeactivationDeps, userId: string): Promise<DeactivationStatus> {
  const row = await deps.admin.from("account_deactivations").select("deactivated_at").eq("user_id", userId).maybeSingle();
  if (row.error) {
    if (!missing(row.error)) console.error("[deactivation] read", row.error.code, row.error.message);
    return { installed: false };
  }
  const [blockers, who] = await Promise.all([deps.admin.rpc("account_deactivation_blockers", { _user: userId }), identity(deps.admin, userId)]);
  if (blockers.error || !who) {
    if (blockers.error && !missing(blockers.error)) console.error("[deactivation] blockers", blockers.error.code, blockers.error.message);
    return { installed: false };
  }
  return { installed: true, deactivated: !!row.data, since: row.data?.deactivated_at ?? null, blockers: knownBlockers(blockers.data), confirm: who.kind };
}

async function run(deps: DeactivationDeps, userId: string, password: string | undefined, step: "account_deactivate" | "account_reactivate", args: Record<string, unknown>): Promise<DeactivationResult> {
  const refused = await confirmIdentity(deps, userId, password);
  if (refused) return { ok: false, error: refused };
  const { data, error } = await deps.admin.rpc(step, { _user: userId, ...args });
  if (error) {
    if (missing(error) || error.code === "42501") return { ok: false, error: DEACTIVATION_TEXT.unavailable };
    console.error("[deactivation]", step, error.code, error.message);
    return { ok: false, error: DEACTIVATION_TEXT.failed };
  }
  const answer = (data ?? {}) as Record<string, unknown>;
  if (answer["ok"] !== true) return { ok: false, error: DEACTIVATION_TEXT.blocked, blockers: knownBlockers(answer["blockers"]) };
  return { ok: true, listingsKeptHidden: answer["listings_kept_hidden"] === true };
}

export const deactivateAccount = (deps: DeactivationDeps, userId: string, password: string | undefined, reason: string | undefined) =>
  run(deps, userId, password, "account_deactivate", { _reason: reason?.trim() ? reason.trim() : null });
export const reactivateAccount = (deps: DeactivationDeps, userId: string, password: string | undefined) => run(deps, userId, password, "account_reactivate", {});

/** Checks a password with a throwaway sign-in that is closed at once; it never touches the member's own session. */
export async function passwordChecker(): Promise<DeactivationDeps["checkPassword"]> {
  const { createClient } = await import("@supabase/supabase-js");
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  return async (email, password) => {
    if (!url || !key) return false;
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error || !data.session) return false;
    await client.auth.signOut({ scope: "local" }).catch(() => undefined);
    return true;
  };
}
