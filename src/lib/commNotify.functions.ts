import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { notifyChatMessage, notifyDirectMessage, notifyGroupMessage, notifyMessageRequest, notifyReaction } from "./commNotify.server";
import { smsConfigured } from "@/server/sms.server";

const id = z.object({ messageId: z.string().uuid() });

/** Tells the recipient about a private message the caller just sent. */
export const notifyDirectMessageFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => id.parse(d))
  .handler(async ({ data, context }) => {
    try { return await notifyDirectMessage(context.userId, data.messageId); }
    catch (e) { console.error("dm notify failed", (e as Error)?.message); return { ok: false as const, reason: "error" }; }
  });

/** Tells the other members of a group about a message the caller just sent there. */
export const notifyGroupMessageFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => id.parse(d))
  .handler(async ({ data, context }) => {
    try { return await notifyGroupMessage(context.userId, data.messageId); }
    catch (e) { console.error("group notify failed", (e as Error)?.message); return { ok: false as const, reason: "error" }; }
  });

/** Tells the other person about a message request the caller just sent, accepted or declined. */
export const notifyMessageRequestFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ otherId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    try { return await notifyMessageRequest(context.userId, data.otherId); }
    catch (e) { console.error("request notify failed", (e as Error)?.message); return { ok: false as const, reason: "error" }; }
  });

/** Tells a message's author about a reaction the caller just added. */
export const notifyReactionFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ scope: z.enum(["dm", "live"]), messageId: z.string().uuid(), emoji: z.string().min(1).max(16) }).parse(d))
  .handler(async ({ data, context }) => {
    try { return await notifyReaction(context.userId, data.scope, data.messageId, data.emoji); }
    catch (e) { console.error("reaction notify failed", (e as Error)?.message); return { ok: false as const, reason: "error" }; }
  });

/** Tells people who were replied to or mentioned in a live comment the caller just posted. */
export const notifyChatMessageFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => id.parse(d))
  .handler(async ({ data, context }) => {
    try { return await notifyChatMessage(context.userId, data.messageId); }
    catch (e) { console.error("chat notify failed", (e as Error)?.message); return { ok: false as const, reason: "error" }; }
  });

/** Whether text messages can actually be delivered. The settings screen never offers SMS as working unless this is true. */
export const getSmsAvailability = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => ({ available: smsConfigured() }));
