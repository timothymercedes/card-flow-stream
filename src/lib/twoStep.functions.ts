import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

/** After a member sets up an authenticator: an audit record, an in-app notice and an account-safety email to the address already on file. */
export const noteAuthenticatorAdded = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { newestAuthenticatorAt } = await import("./payoutStepUp.server");
    const at = await newestAuthenticatorAt(supabaseAdmin, context.userId);
    // Only when one really was added in the last ten minutes: a caller cannot make the notice fire at will.
    if (at == null || Date.now() / 1000 - at > 600) return { ok: false as const };
    const admin = supabaseAdmin as any;
    try {
      await admin.from("account_audit_log").insert({ subject_user_id: context.userId, actor_user_id: context.userId, event_type: "admin_note", severity: "medium", summary: "Authenticator app added to the account", details: { at: new Date(at * 1000).toISOString() } });
      const { previewOnLiveRecords } = await import("./paymentClients.server");
      if (!previewOnLiveRecords()) await admin.rpc("notify_user", { _user_id: context.userId, _type: "security", _category: "account", _body: "An authenticator app was added to your account for two-step verification. If this was not you, change your password now and contact support.", _link: "/settings" });
      await (await import("./eventEmails.server")).sendEventEmail(admin, context.userId, "security_alert", { eventId: `authenticator-added-${Math.floor(at)}`, headline: "An authenticator app was added to your account", detail: "Two-step verification now protects changes to your bank and payout settings. If you did not set this up, change your password right away and contact us.", path: "/settings" });
    } catch (e) { console.error("[two-step] notice failed", (e as Error)?.message); }
    return { ok: true as const };
  });

/**
 * Recovery for a member who lost their authenticator. Owner only, with a written reason; recorded before anything is
 * removed. It does not sign anyone in: the member still needs their password, and a new authenticator only counts for
 * payout changes after a fresh sign-in. The member is told in the app and by email.
 */
export const ownerResetMemberTwoStep = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ username: z.string().trim().min(1).max(60), reason: z.string().trim().min(10).max(500) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: roles, error: roleError } = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId).eq("role", "owner");
    if (roleError || !roles?.length) return { ok: false as const, error: "Only the Owner can reset a member's two-step verification." };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const { data: member } = await admin.from("profiles").select("id,username").ilike("username", (await import("./vaultPublic")).exactUsernamePattern(data.username.replace(/^@/, ""))).maybeSingle();
    if (!member) return { ok: false as const, error: "No member has that username. Nothing was changed." };
    if (member.id === context.userId) return { ok: false as const, error: "You cannot reset your own two-step verification here. Nothing was changed." };
    const { data: account, error } = await admin.auth.admin.getUserById(member.id);
    if (error || !account?.user) return { ok: false as const, error: "That account could not be read. Nothing was changed." };
    const factors = ((account.user.factors ?? []) as { id: string }[]);
    if (!factors.length) return { ok: false as const, error: "That member has no authenticator set up. Nothing was changed." };
    const log = await admin.from("admin_action_log").insert({ admin_id: context.userId, action: "member_two_step_reset", target_table: "profiles", target_id: member.id, subject_user_id: member.id, reason: data.reason, before_state: { authenticators: factors.length } });
    if (log.error) return { ok: false as const, error: "The reset could not be recorded, so nothing was changed." };
    for (const f of factors) { const r = await admin.auth.admin.mfa.deleteFactor({ id: f.id, userId: member.id }); if (r.error) return { ok: false as const, error: "The authenticator could not be removed. The attempt was recorded." }; }
    try {
      await admin.from("account_audit_log").insert({ subject_user_id: member.id, actor_user_id: context.userId, event_type: "admin_note", severity: "high", summary: "Two-step verification reset by the Owner after an identity check", details: { reason: data.reason } });
      const { previewOnLiveRecords } = await import("./paymentClients.server");
      if (!previewOnLiveRecords()) await admin.rpc("notify_user", { _user_id: member.id, _type: "security", _category: "account", _body: "Your two-step verification was reset at your request. Sign in again and set up a new authenticator before changing bank or payout settings. If you did not ask for this, change your password now and contact support.", _link: "/payouts" });
      await (await import("./eventEmails.server")).sendEventEmail(admin, member.id, "security_alert", { eventId: `two-step-reset-${Date.now()}`, headline: "Your two-step verification was reset", detail: "PullBid Live removed the authenticator from your account after a recovery request. Sign in again and set up a new one before changing bank or payout settings. If you did not ask for this, change your password right away and contact us.", path: "/payouts" });
    } catch (e) { console.error("[two-step] reset notice failed", (e as Error)?.message); }
    return { ok: true as const, username: String(member.username) };
  });
