import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { loadLiveShipping, saveLiveShipping } from "./liveShippingSettings.server";

/** The signed-in seller's Live shipping: their saved settings, or what carried over from their last show. */
export const getMyLiveShippingSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => loadLiveShipping(context.supabase as any, context.userId));

const saveInput = z.object({
  preset: z.string().max(20), method: z.string().max(200), priceCents: z.number(), weightOz: z.number(),
  applyToOpenShows: z.boolean().optional(),
});

/** Saves the seller's own settings. The seller is always the verified caller. */
export const saveMyLiveShippingSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => saveInput.parse(d))
  .handler(async ({ data, context }) =>
    saveLiveShipping(context.supabase as any, context.userId, data, { applyToOpenShows: data.applyToOpenShows !== false }));
