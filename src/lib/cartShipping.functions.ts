import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Apply combined, rule-based shipping to the caller's unpaid cart orders, per seller, add accepted offers at the offer price, and report which items have sold. */
export const syncCartShipping = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { applyCombinedShipping } = await import("./shippingEnforce.server");
    // Accepted offers go into the cart at the offer price as soon as the seller accepts.
    const { loadCartAcceptedOffers } = await import("./acceptedOfferCheckout.server");
    let acceptedOffers: Awaited<ReturnType<typeof loadCartAcceptedOffers>> = { byOrderId: {}, needAddress: [] };
    try { acceptedOffers = await loadCartAcceptedOffers(supabaseAdmin, context.userId); } catch (e) { console.error("accepted offer cart sync failed", e); }
    // Accepted Vault offers go into the cart at the agreed amount; nothing happens while Vault offers are not switched on.
    const { loadCartVaultOffers } = await import("./vaultOfferCheckout.server");
    let vaultOffers: Awaited<ReturnType<typeof loadCartVaultOffers>> = { byOrderId: {}, needAddress: [] };
    try { vaultOffers = await loadCartVaultOffers(supabaseAdmin, context.userId); } catch (e) { console.error("vault offer cart sync failed", e); }
    const { data } = await supabaseAdmin.from("orders")
      .select("id,amount,shipping_amount,quantity,listing_id,stream_id,created_at,ship_country,title,seller_id")
      .eq("buyer_id", context.userId).eq("payment_status", "awaiting_payment").limit(200);
    // Items someone else has bought stay in the cart (marked sold) but never count toward shipping or the total.
    const { findSoldOrderIds } = await import("./cartAvailability.server");
    const rows = (data ?? []).map((o) => ({ ...o, buyer_id: context.userId }));
    let soldOrderIds: string[] = [];
    let availabilityKnown = true;
    try { soldOrderIds = await findSoldOrderIds(supabaseAdmin, rows); } catch (e) { availabilityKnown = false; console.error("cart availability check failed", e); }
    const sold = new Set(soldOrderIds);
    const bySeller = new Map<string, any[]>();
    for (const o of rows) { if (o.seller_id && !sold.has(o.id)) bySeller.set(o.seller_id, [...(bySeller.get(o.seller_id) ?? []), o]); }
    for (const group of bySeller.values()) {
      try { await applyCombinedShipping(supabaseAdmin, group); } catch (e) { console.error("cart shipping sync failed", e); }
    }
    return { ok: true, soldOrderIds, availabilityKnown, acceptedOffers, vaultOffers };
  });
