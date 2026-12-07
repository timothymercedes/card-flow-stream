import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { SHARE_CHANNELS, shareTarget, type ShareState, type SharedPostCard } from "./postShare";

async function admin() { return (await import("./personalProfileVisitor.server")).admin(); }

/** The post as this reader may see it, plus whether they have reposted it. Unavailable posts return no content at all. */
export const getSharedPost = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => shareTarget.parse(input))
  .handler(async ({ data, context }): Promise<{ card: SharedPostCard; state: ShareState }> => {
    const s = await import("./postShare.server");
    const card = await s.loadShareCard(context.supabase, context.userId, data.source, data.postId, getRequest());
    const { SHARE_STATE_OFF } = await import("./postShare");
    if (!card.available) return { card, state: SHARE_STATE_OFF };
    return { card, state: await s.readShareState(await admin(), context.userId, data.source, data.postId) };
  });

export const setPostRepost = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => shareTarget.extend({ on: z.boolean() }).parse(input))
  .handler(async ({ data, context }): Promise<ShareState> => {
    const s = await import("./postShare.server");
    const db = await admin();
    // Removing your own repost is always allowed; creating one needs current access to the original.
    if (data.on) {
      const card = await s.loadShareCard(context.supabase, context.userId, data.source, data.postId, getRequest());
      if (!card.available) throw new Error("This post is not available to you.");
      const created = await s.applyRepost(db, context.userId, data.source, data.postId, true);
      if (created) {
        try {
          const { notifyPostActivity } = await import("./commNotify.server");
          const { postSharePath } = await import("./postShare");
          await notifyPostActivity(context.userId, card.authorId, "repost", postSharePath(data.source, data.postId));
        } catch (e) { console.error("repost alert failed", (e as Error)?.message); }
      }
    } else await s.applyRepost(db, context.userId, data.source, data.postId, false);
    return s.readShareState(db, context.userId, data.source, data.postId);
  });

/** Counts a share made by message, link or the device share sheet. Only for posts the member can see. */
export const recordPostShare = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => shareTarget.extend({ channel: z.enum(SHARE_CHANNELS), recipientId: z.string().uuid().nullable().default(null) }).parse(input))
  .handler(async ({ data, context }) => {
    const s = await import("./postShare.server");
    const card = await s.loadShareCard(context.supabase, context.userId, data.source, data.postId, getRequest());
    if (!card.available) return { counted: false };
    return { counted: await s.recordShare(await admin(), context.userId, data.source, data.postId, data.channel, data.channel === "message" ? data.recipientId : null) };
  });

export const listPostReposts = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ userId: z.string().uuid().optional() }).parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const s = await import("./postShare.server");
    return s.listReposts(context.supabase, await admin(), context.userId, data.userId ? { kind: "user", userId: data.userId } : { kind: "feed" }, getRequest());
  });
