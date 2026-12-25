import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { COUNTER_MAX_CENTS } from "./listingCounter";

const hours = z.union([z.literal(1), z.literal(2), z.literal(6), z.literal(12), z.literal(24)]);

const offer = z.object({ offerId: z.string().uuid() });

/** Seller sends a counteroffer on a Marketplace offer. */
export const sellerCounterOffer = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i) => offer.extend({ cents: z.number().int().positive().max(COUNTER_MAX_CENTS), hours }).parse(i))
  .handler(async ({ data, context }) => {
    const { counterAsSeller } = await import("./listingCounter.server");
    return counterAsSeller(context.supabase, data.offerId, data.cents, data.hours);
  });

/** Buyer accepts (at the exact price they were shown) or declines a seller's counteroffer. */
export const buyerAnswerCounter = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i) => offer.extend({ agree: z.boolean(), expectedCents: z.number().int().positive().max(COUNTER_MAX_CENTS).nullable() }).parse(i))
  .handler(async ({ data, context }) => {
    const { answerCounterAsBuyer } = await import("./listingCounter.server");
    return answerCounterAsBuyer(context.supabase, data.offerId, data.agree, data.expectedCents);
  });

/** Buyer answers a seller's counteroffer with a new price of their own. */
export const buyerCounterOffer = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i) => offer.extend({ cents: z.number().int().positive().max(COUNTER_MAX_CENTS), hours }).parse(i))
  .handler(async ({ data, context }) => {
    const { counterAsBuyer } = await import("./listingCounter.server");
    return counterAsBuyer(context.supabase, data.offerId, data.cents, data.hours);
  });

/** The signed-in buyer's own Marketplace offers. */
export const getMyListingOffers = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { loadBuyerOffers } = await import("./listingCounter.server");
  return loadBuyerOffers(context.supabase, context.userId);
});

/** The negotiation record of one offer, readable only by its buyer and seller. */
export const getOfferHistory = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i) => offer.extend({ kind: z.enum(["listing", "vault"]).optional() }).parse(i))
  .handler(async ({ data, context }) => {
    const { loadOfferHistory } = await import("./listingCounter.server");
    return loadOfferHistory(context.supabase, data.offerId, data.kind ?? "listing");
  });

/** Shipping, fee, tax and total of the caller's own accepted offer, worked out as the cart works them out. */
export const getAcceptedOfferSummary = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i) => offer.parse(i))
  .handler(async ({ data, context }) => {
    const { loadAcceptedOfferSummary } = await import("./listingCounter.server");
    return loadAcceptedOfferSummary(context.supabase, context.userId, data.offerId);
  });
