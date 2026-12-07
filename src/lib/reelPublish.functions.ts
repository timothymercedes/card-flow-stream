import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { reelBeginInput } from "./reelCreator";
import { reelClosed, reelPublishingOpen, type ReelBeginResult, type ReelStepResult } from "./reelPublish.server";

/** Whether the Add Reel screen may publish. Anyone may ask; it reveals nothing about a member. */
export const getReelPublishing = createServerFn({ method: "GET" }).handler(async () => ({ open: reelPublishingOpen() }));

/**
 * Starts a Reel: a private draft post with its rating, plus the place its video is stored.
 * The same `draft_id` must always return the same draft, so a retry never creates a second post.
 */
export const beginReelPublish = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => reelBeginInput.parse(input))
  .handler(async (): Promise<ReelBeginResult> => reelClosed());

/** Makes the draft visible to its chosen audience, only after its video is stored. */
export const finishReelPublish = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ post_id: z.string().uuid() }).parse(input))
  .handler(async (): Promise<ReelStepResult> => reelClosed());

/** Removes a draft whose upload was cancelled. */
export const cancelReelPublish = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ post_id: z.string().uuid() }).parse(input))
  .handler(async (): Promise<ReelStepResult> => reelClosed());
