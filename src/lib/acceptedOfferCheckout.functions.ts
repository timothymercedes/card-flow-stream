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

/** The buyer gives up an accepted offer before paying: the unpaid cart item goes and the listing returns to sale at its own price. */
export const cancelAcceptedOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ listingId: z.string().uuid() }).parse(i))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { releaseAcceptedOffer } = await import("./acceptedOfferRelease.server");
    const { releaseFailureMessage } = await import("./acceptedOfferRelease");
    const { data: offer } = await supabaseAdmin.from("offers").select("id")
      .eq("listing_id", data.listingId).eq("buyer_id", context.userId).eq("status", "accepted")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!offer) return { ok: false as const, message: releaseFailureMessage("not_accepted") };
    const r = await releaseAcceptedOffer(supabaseAdmin, { offerId: offer.id as string, buyerId: context.userId, reason: "buyer_cancelled" });
    return r.ok ? { ok: true as const, message: "Offer cancelled. You were not charged and the item is back on sale." } : { ok: false as const, message: releaseFailureMessage(r.code) };
  });

/** The highest bidder of a finished Marketplace auction gets (or reuses) one unpaid order at the winning bid, paid through the normal checkout. */
export const prepareAuctionWinOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ listingId: z.string().uuid() }).parse(i))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { completeEndedAuction } = await import("./auctionWin.server");
    const r = await completeEndedAuction(supabaseAdmin, data.listingId, context.userId);
    return "error" in r ? { error: r.error, needsAddress: r.needsAddress === true } : { orderId: r.orderId, alreadyPaid: r.alreadyPaid };
  });
