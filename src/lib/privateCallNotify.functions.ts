import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { privateCallPushExpiry } from './privateCall';

/** Rings the phones and browsers of the people the caller has just invited to a private call.
 *  The server re-reads the call: only people still ringing, invited by the caller in the last minute
 *  and not silencing calls are alerted, so this can never be used to send alerts to anyone else. */
export const notifyPrivateCallFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ callId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { sendPushToUsers } = await import("@/server/push.server");
      const db = supabaseAdmin as any;
      const now = Date.now(), since = new Date(now - 60_000).toISOString();
      const [{ data: call }, { data: rows }, { data: me }, { data: inviter }] = await Promise.all([
        db.from("private_calls").select("id, kind, group_id, status, ends_at").eq("id", data.callId).maybeSingle(),
        db.from("private_call_participants").select("user_id, ring_expires_at").eq("call_id", data.callId).eq("invited_by", context.userId)
          .eq("status", "ringing").eq("silenced", false).gte("invited_at", since),
        db.from("profiles").select("username").eq("id", context.userId).maybeSingle(),
        db.from("private_call_participants").select("status").eq("call_id", data.callId).eq("user_id", context.userId).maybeSingle(),
      ]);
      if (!call || inviter?.status !== 'joined' || !rows?.length) return { sent: 0 };
      const what = `${call.group_id ? "group " : ""}${call.kind === "video" ? "video" : "voice"} call`;
      const results = await Promise.all((rows as { user_id: string; ring_expires_at: string | null }[]).map(async row => {
        const expiresAt = privateCallPushExpiry(call.status, call.ends_at, row.ring_expires_at, Date.now());
        if (!expiresAt) return { sent: 0 };
        return sendPushToUsers([row.user_id], {
        title: `Incoming ${what}`, body: `@${me?.username ?? "A member"} is calling you on PullBid Live`,
        url: call.group_id ? `/messages/group/${call.group_id}` : `/messages/${context.userId}`, tag: `call-${call.id}`,
        callId: call.id, expiresAt,
        }, "social");
      }));
      return { sent: results.reduce((sum, result) => sum + result.sent, 0) };
    } catch (e) {
      console.error("private call alert failed", (e as Error)?.message);
      return { sent: 0 };
    }
  });
