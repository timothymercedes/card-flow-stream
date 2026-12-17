import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { broadcastReadiness, liveReadinessDeps } from "./broadcastReady.server";

/** The host asks, before starting an auction round, whether the video service is receiving the broadcast. */
export const checkBroadcastReady = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ streamId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => broadcastReadiness(context.userId, data.streamId, liveReadinessDeps()));
