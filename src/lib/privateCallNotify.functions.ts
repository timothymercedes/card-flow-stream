import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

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
      const since = new Date(Date.now() - 60_000).toISOString();
      const [{ data: call }, { data: rows }, { data: me }] = await Promise.all([
        db.from("private_calls").select("id, kind, group_id, status").eq("id", data.callId).maybeSingle(),
        db.from("private_call_participants").select("user_id").eq("call_id", data.callId).eq("invited_by", context.userId)
          .eq("status", "ringing").eq("silenced", false).gte("invited_at", since),
        db.from("profiles").select("username").eq("id", context.userId).maybeSingle(),
      ]);
      const ids = ((rows ?? []) as { user_id: string }[]).map((r) => r.user_id);
      if (!call || call.status === "ended" || !ids.length) return { sent: 0 };
      const what = `${call.group_id ? "group " : ""}${call.kind === "video" ? "video" : "voice"} call`;
      const result = await sendPushToUsers(ids, {
        title: `Incoming ${what}`, body: `@${me?.username ?? "A member"} is calling you on PullBid Live`,
        url: call.group_id ? `/messages/group/${call.group_id}` : `/messages/${context.userId}`, tag: `call-${call.id}`,
      }, "social");
      return { sent: result.sent };
    } catch (e) {
      console.error("private call alert failed", (e as Error)?.message);
      return { sent: 0 };
    }
  });
