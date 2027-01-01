import { createServerFn } from "@tanstack/react-start";
import { CANCEL_REPOST_CLOSED_MESSAGE, cancelRepostReleased } from "./sellerSales";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const id = (key: string) => (i: unknown) => z.object({ [key]: z.string().uuid() }).parse(i) as Record<string, string>;

/** The signed-in seller's offers and sales, grouped for the Seller Hub. */
export const getSellerSales = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { loadSellerSales } = await import("./sellerSales.server");
  return loadSellerSales(context.supabase, supabaseAdmin, context.userId);
});

export const sellerAcceptOffer = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(id("offerId")).handler(async ({ data, context }) => {
  const { acceptOfferAsSeller } = await import("./sellerSales.server");
  const r = await acceptOfferAsSeller(context.supabase, data["offerId"]!);
  if (r.ok) { const { sendActivityAlert } = await import("./activityNotify.server"); await sendActivityAlert(context.userId, { event: "offer_response", offerId: data["offerId"]! }).catch(() => null); }
  return r;
});

export const sellerDeclineOffer = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(id("offerId")).handler(async ({ data, context }) => {
  const { declineOfferAsSeller } = await import("./sellerSales.server");
  const r = await declineOfferAsSeller(context.supabase, context.userId, data["offerId"]!);
  if (r.ok) { const { sendActivityAlert } = await import("./activityNotify.server"); await sendActivityAlert(context.userId, { event: "offer_response", offerId: data["offerId"]! }).catch(() => null); }
  return r;
});

export const sellerRemindBuyer = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(id("orderId")).handler(async ({ data, context }) => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { remindBuyer } = await import("./sellerSales.server");
  return remindBuyer(supabaseAdmin, context.userId, data["orderId"]!);
});

/** Step 1: cancel an unpaid sale after its payment window. Never reposts the item. */
export const sellerCancelUnpaidSale = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(id("orderId")).handler(async ({ data, context }) => {
  if (!cancelRepostReleased(process.env["SELLER_CANCEL_REPOST_RELEASED"])) return { ok: false, message: CANCEL_REPOST_CLOSED_MESSAGE };
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { cancelUnpaidSale } = await import("./sellerSales.server");
  return cancelUnpaidSale(supabaseAdmin, context.userId, data["orderId"]!);
});

/** Step 2: the seller reposts an item whose unpaid sale was cancelled. */
export const sellerRepostItem = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(id("listingId")).handler(async ({ data, context }) => {
  if (!cancelRepostReleased(process.env["SELLER_CANCEL_REPOST_RELEASED"])) return { ok: false, message: CANCEL_REPOST_CLOSED_MESSAGE };
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { repostItem } = await import("./sellerSales.server");
  return repostItem(supabaseAdmin, context.userId, data["listingId"]!);
});

/** The seller reposts a unit whose paid order was cancelled and fully refunded before anything shipped. */
// Approved by the Owner on Jan 1 2027 as its own repair. It is one conditional listing update that moves no money, so
// it does not wait for the switch that keeps cancelling unpaid sales closed.
export const sellerRepostRefundedUnit = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(id("orderId")).handler(async ({ data, context }) => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { repostRefundedUnit } = await import("./sellerSales.server");
  return repostRefundedUnit(supabaseAdmin, context.userId, data["orderId"]!);
});
