import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Totals for the signed-in seller's own listings only. */
export const getMyListingStatsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { sellerListingStats } = await import("./myListings.server");
    return sellerListingStats(supabaseAdmin, context.userId);
  });
