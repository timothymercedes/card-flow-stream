import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { offerOrderAmounts, orderItemCents, validateAcceptedOffer } from "./acceptedOfferOrder";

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
    const admin = supabaseAdmin as any;
    const userId = context.userId;
    const { data: listing } = await admin.from("listings")
      .select("id,seller_id,channel,closed_by,closed_winner_id,shipping_price,title,image_url")
      .eq("id", data.listingId).maybeSingle();
    const { data: offer } = await admin.from("offers")
      .select("id,buyer_id,status,amount,listing_id")
      .eq("listing_id", data.listingId).eq("buyer_id", userId).eq("status", "accepted")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    const check = validateAcceptedOffer({ offer, listing, callerId: userId });
    if (!check.ok) return { error: check.reason };

    const { data: existing } = await admin.from("orders")
      .select("id,payment_status,amount,shipping_amount").eq("listing_id", data.listingId).eq("buyer_id", userId)
      .in("payment_status", ["awaiting_payment", "paid"]).limit(1).maybeSingle();
    if (existing) {
      // The item part of an unpaid offer order may never be more than the accepted offer.
      if (existing.payment_status === "awaiting_payment" && orderItemCents(existing) > Math.round(check.amount * 100)) {
        const fixed = offerOrderAmounts(check.amount, Number(existing.shipping_amount || 0));
        await admin.from("orders").update(fixed).eq("id", existing.id).eq("payment_status", "awaiting_payment");
      }
      return { orderId: existing.id as string, alreadyPaid: existing.payment_status === "paid" };
    }

    const { data: p } = await admin.from("profiles")
      .select("full_name,username,address_line1,address_city,address_state,address_zip,address_country")
      .eq("id", userId).maybeSingle();
    if (!p?.address_line1 || !p?.address_city || !p?.address_zip) return { error: "Add your shipping address in Settings before paying" };
    const { data: order, error } = await admin.from("orders").insert({
      listing_id: listing.id, buyer_id: userId, seller_id: listing.seller_id,
      title: listing.title, item_image_url: listing.image_url,
      ...offerOrderAmounts(check.amount, check.shipping), quantity: 1,
      status: "pending", payment_status: "awaiting_payment",
      idempotency_key: `offer:${offer.id}`,
      ship_name: p.full_name || p.username || "", ship_address: p.address_line1, ship_city: p.address_city,
      ship_state: p.address_state || "", ship_zip: p.address_zip, ship_country: p.address_country || "US",
    }).select("id").single();
    if (error) return { error: error.message };
    // Shipping follows the same rules as every Marketplace order, combined with anything else unpaid from this seller.
    try {
      const { applyCombinedShipping } = await import("./shippingEnforce.server");
      const { data: group } = await admin.from("orders")
        .select("id,amount,shipping_amount,quantity,listing_id,stream_id,created_at,ship_country,title,seller_id")
        .eq("buyer_id", userId).eq("seller_id", listing.seller_id).eq("payment_status", "awaiting_payment").limit(200);
      await applyCombinedShipping(admin, group ?? []);
    } catch (e) { console.error("offer order shipping sync failed", e); }
    return { orderId: order.id as string, alreadyPaid: false };
  });
