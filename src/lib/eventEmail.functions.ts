import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const FRESH_MS = 10 * 60_000;
const hourBucket = () => new Date().toISOString().slice(0, 13);

const schema = z.discriminatedUnion("event", [
  z.object({ event: z.literal("seller_approved"), userId: z.string().uuid() }).strict(),
  z.object({ event: z.literal("ticket_created"), ticketId: z.string().uuid() }).strict(),
  z.object({ event: z.literal("dispute_opened"), disputeId: z.string().uuid() }).strict(),
  z.object({ event: z.literal("dispute_decision"), disputeId: z.string().uuid() }).strict(),
  z.object({ event: z.literal("email_change_requested") }).strict(),
  z.object({ event: z.literal("password_changed") }).strict(),
]);

/**
 * Emails for steps the browser completes through the database or the sign-in service. The browser only names the
 * event and its record; the server re-reads the record, decides the recipient and wording, and refuses anything
 * that is not true (not staff, not approved, not the caller's own ticket, not recent).
 */
export const announceEventFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => schema.parse(d))
  .handler(async ({ data, context }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { sendEventEmail } = await import("./eventEmails.server");
      const db = supabaseAdmin as any;
      const me = context.userId;
      if (data.event === "seller_approved") {
        const [owner, admin] = await Promise.all([db.rpc("has_role", { _user_id: me, _role: "owner" }), db.rpc("has_role", { _user_id: me, _role: "admin" })]);
        if (owner.data !== true && admin.data !== true) return { sent: false };
        const { data: p } = await db.from("profiles").select("seller_status, verification_status").eq("id", data.userId).maybeSingle();
        if (!p || p.seller_status !== "approved") return { sent: false };
        return sendEventEmail(db, data.userId, "seller_approved", { eventId: data.userId });
      }
      if (data.event === "ticket_created") {
        const { data: t } = await db.from("support_tickets").select("id, user_id, subject, created_at").eq("id", data.ticketId).maybeSingle();
        if (!t || t.user_id !== me || Date.now() - new Date(t.created_at).getTime() > FRESH_MS) return { sent: false };
        return sendEventEmail(db, me, "support_ticket", { eventId: `created-${t.id}`, reference: `Ticket ${String(t.id).slice(0, 8).toUpperCase()}`, path: "/support",
          detail: "Thanks for contacting PullBid Live. Our team will reply inside PullBid Live. Open Support to add details or read the answer." });
      }
      if (data.event === "dispute_opened" || data.event === "dispute_decision") {
        const { data: d } = await db.from("disputes").select("id, order_id, reporter_id, reported_user_id, buyer_id, seller_id, created_at, initial_decision_at").eq("id", data.disputeId).maybeSingle();
        if (!d) return { sent: false };
        const path = "/disputes";
        const reference = `Dispute ${String(d.id).slice(0, 8).toUpperCase()}`;
        if (data.event === "dispute_opened") {
          if (d.reporter_id !== me || Date.now() - new Date(d.created_at).getTime() > FRESH_MS) return { sent: false };
          await sendEventEmail(db, me, "refund_dispute", { eventId: `opened-${d.id}`, reference, path, headline: "We received your dispute", detail: "Our team will review it and both sides can add details and evidence in the dispute. You will be told when there is a decision." });
          const other = d.reported_user_id ?? d.seller_id;
          if (other && other !== me) await sendEventEmail(db, other, "refund_dispute", { eventId: `opened-${d.id}`, reference, path, headline: "A dispute was opened on one of your orders", detail: "Open the dispute to read it and add your side and evidence. Our team reviews both sides before deciding." });
          return { sent: true };
        }
        const [owner, admin] = await Promise.all([db.rpc("has_role", { _user_id: me, _role: "owner" }), db.rpc("has_role", { _user_id: me, _role: "admin" })]);
        if ((owner.data !== true && admin.data !== true) || !d.initial_decision_at || Date.now() - new Date(d.initial_decision_at).getTime() > FRESH_MS) return { sent: false };
        for (const who of new Set([d.buyer_id ?? d.reporter_id, d.seller_id ?? d.reported_user_id].filter(Boolean) as string[]))
          await sendEventEmail(db, who, "refund_dispute", { eventId: `decision-${d.id}-${d.initial_decision_at}`, reference, path, headline: "A decision was made on your dispute", detail: "Open the dispute to read the decision and the reasons. Both sides keep their right to appeal within the time shown there." });
        return { sent: true };
      }
      // Account safety notices go to the address the verified session was issued for, never one the browser names.
      const to = (context.claims as { email?: string } | undefined)?.email;
      if (!to) return { sent: false };
      if (data.event === "email_change_requested") {
        // Remember, where only the server can write, which address the change was requested from.
        const { EMAIL_CHANGE_FROM_KEY } = await import("./emailChangeAlert");
        await supabaseAdmin.auth.admin.updateUserById(me, { app_metadata: { [EMAIL_CHANGE_FROM_KEY]: to.trim().toLowerCase() } }).catch(() => {});
        return sendEventEmail(db, me, "security_alert", { eventId: `email-change-${hourBucket()}`, to, headline: "A change of your sign-in email was requested",
          detail: "Someone signed in to your PullBid Live account asked to change its email address. The change only happens after it is confirmed by email. If this wasn't you, change your password now.", path: "/settings?section=account" });
      }
      return sendEventEmail(db, me, "security_alert", { eventId: `password-${hourBucket()}`, to, headline: "Your PullBid Live password was changed",
        detail: "Your password was just changed. If this was you, there is nothing more to do. If it wasn't, reset your password right away and contact Support.", path: "/settings?section=sessions" });
    } catch (e) { console.error("announce event failed", (e as Error)?.message); return { sent: false }; }
  });

/**
 * After a member confirms a new sign-in email, keeps the address used for their notices in step with it and tells
 * the previous address. The new address comes only from the sign-in service's own record of the caller.
 */
export const syncAccountEmailFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const db = supabaseAdmin as any;
      const { data: account } = await supabaseAdmin.auth.admin.getUserById(context.userId);
      const signedIn = account?.user ?? null;
      const current = signedIn?.email?.trim().toLowerCase();
      if (!signedIn || !current || !signedIn.email_confirmed_at) return { changed: false };
      const { data: p } = await db.from("profiles").select("email").eq("id", context.userId).maybeSingle();
      const previous = typeof p?.email === "string" ? p.email.trim().toLowerCase() : null;
      if (!p || previous === current) return { changed: false };
      const { error } = await db.from("profiles").update({ email: current }).eq("id", context.userId);
      if (error) return { changed: false };
      // The notice goes only to the address the server recorded at the request, never the member-editable profile email.
      const { EMAIL_CHANGE_FROM_KEY, emailChangeAlertRecipient } = await import("./emailChangeAlert");
      const alertTo = emailChangeAlertRecipient((signedIn.app_metadata as Record<string, unknown> | undefined)?.[EMAIL_CHANGE_FROM_KEY], current);
      await supabaseAdmin.auth.admin.updateUserById(context.userId, { app_metadata: { [EMAIL_CHANGE_FROM_KEY]: null } }).catch(() => {});
      if (alertTo) {
        const { sendEventEmail } = await import("./eventEmails.server");
        const masked = current.replace(/^(.).*(@.*)$/, "$1•••$2");
        await sendEventEmail(db, context.userId, "security_alert", { eventId: `email-changed-${current.length}-${new Date().toISOString().slice(0, 10)}`, to: alertTo,
          headline: "Your PullBid Live sign-in email was changed", detail: `Your account now signs in with ${masked}. This address will no longer receive account emails. If you did not make this change, contact Support right away.`, path: "/support" });
      }
      return { changed: true };
    } catch (e) { console.error("account email sync failed", (e as Error)?.message); return { changed: false }; }
  });
