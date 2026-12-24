import { readBetaClaim } from "@/server/betaToken.server";
import { bearerToken } from "./betaStaffAccess.server";
import { requestReadClient, type VerifiedActor } from "./securityAccount.server";

/**
 * A valid signed browser admission becomes a private, account-bound database grant.
 * `verified` is accepted only for this request's own token; otherwise the sign-in and account
 * status are checked here. Every check still has to pass, in the same order of dependence.
 */
export async function betaAccountAllowed(request: Request, verified?: VerifiedActor): Promise<boolean> {
  const token = bearerToken(request);
  if (!token) return false;
  const caller = requestReadClient(`Bearer ${token}`);
  let actor: { id: string; anonymous: boolean };
  if (verified && verified.token.trim() === token) actor = verified;
  else {
    const [user, active] = await Promise.all([caller.auth.getUser(token), caller.rpc("security_actor_active")]);
    if (user.error || !user.data.user) return false;
    if (active.error || active.data !== true) return false;
    actor = { id: user.data.user.id, anonymous: user.data.user.is_anonymous === true };
  }
  if (!actor.id || actor.anonymous) return false;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const secret = process.env["BETA_PASSWORD"] ?? "";
  const epoch = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)))).map(b => b.toString(16).padStart(2, "0")).join("");
  const config = await supabaseAdmin.from("beta_runtime_config").update({ credential_epoch: epoch }).eq("id", true);
  if (config.error) return false;
  const claim = await readBetaClaim(request);
  if (claim && (claim.via === "password" || claim.via === "code")) {
    let valid = claim.via === "password";
    if (claim.via === "code" && claim.inviteId) {
      const invite = await supabaseAdmin.from("beta_invites").select("active").eq("id", claim.inviteId).maybeSingle();
      valid = !invite.error && invite.data?.active === true;
    }
    if (valid) {
      const grant = await supabaseAdmin.from("beta_account_grants").upsert({ user_id: actor.id, via: claim.via, invite_id: claim.via === "code" ? claim.inviteId ?? null : null, expires_at: new Date(claim.exp * 1000).toISOString(), credential_epoch: epoch });
      if (grant.error) return false;
      // An invitation is how a member joins the private testing program.
      if (claim.via === "code") await supabaseAdmin.from("tester_accounts").upsert({ user_id: actor.id, note: "Joined with an invitation code" }, { onConflict: "user_id", ignoreDuplicates: true });
    }
  }
  const allowed = await caller.rpc("security_beta_actor_allowed");
  return !allowed.error && allowed.data === true;
}
