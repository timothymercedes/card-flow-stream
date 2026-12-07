import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Winning buyer of an accepted Marketplace offer gets (or reuses) one unpaid order at the
 * offer price. Payment then runs through the normal Marketplace checkout, so commission is
 * reserved by the shared row-locked allocator and confirmed only by verified payment.
 */
export const prepareAcceptedOfferOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ listingId: z.string().uuid() }).parse(i))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { ensureAcceptedOfferOrder } = await import("./acceptedOfferCheckout.server");
    const r = await ensureAcceptedOfferOrder(supabaseAdmin, context.userId, data.listingId);
    return "error" in r ? { error: r.error } : r;
  });
