import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Apply combined, rule-based shipping to the caller's unpaid cart orders, per seller. */
export const syncCartShipping = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { applyCombinedShipping } = await import("./shippingEnforce.server");
    const { data } = await supabaseAdmin.from("orders")
      .select("id,amount,shipping_amount,quantity,listing_id,stream_id,created_at,ship_country,title,seller_id")
      .eq("buyer_id", context.userId).eq("payment_status", "awaiting_payment").limit(200);
    const bySeller = new Map<string, any[]>();
    for (const o of data ?? []) { if (o.seller_id) bySeller.set(o.seller_id, [...(bySeller.get(o.seller_id) ?? []), o]); }
    for (const group of bySeller.values()) {
      try { await applyCombinedShipping(supabaseAdmin, group); } catch (e) { console.error("cart shipping sync failed", e); }
    }
    return { ok: true };
  });
