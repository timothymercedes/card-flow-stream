import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Seller-only: subscribe the order's saved tracking number to carrier delivery updates.
export const registerOrderTrackingFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ orderId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { existingEasyPostTracking } = await import("./easypostTracking.server");
    const { easyPostKey } = await import("./easypost.server");
    let shipmentId: string | null = null;
    const { registerSellerOrderTracking } = await import("./orderTracking.server");
    return registerSellerOrderTracking({
      readOrder: async (id) => {
        const { data: o, error } = await supabaseAdmin.from("orders").select("id, seller_id, tracking_number, carrier,label_transaction_id").eq("id", id).maybeSingle();
        if (error) throw new Error("Order couldn't be loaded");
        shipmentId = o?.label_transaction_id ?? null;
        return o;
      },
      register: (_carrier, tracking) => existingEasyPostTracking(shipmentId, tracking),
      // Only an order still saved with this number and no carrier is touched; a label bought here is never rewritten.
      saveCarrier: async (orderId, carrier, tracking) => {
        const { data: rows, error } = await supabaseAdmin.from("orders").update({ carrier }).eq("id", orderId).eq("seller_id", context.userId).eq("tracking_number", tracking).is("carrier", null).is("label_transaction_id", null).select("id");
        return !error && !!rows?.length;
      },
      testMode: easyPostKey(process.env)?.mode !== "production",
      logEvent: async (orderId, message, raw) => {
        const { error } = await supabaseAdmin.from("shipment_events").insert({ order_id: orderId, source: "seller_tracking_registration", message, raw } as any);
        if (error) console.error("[orderTracking] event log failed", error.message);
      },
    }, context.userId, data.orderId);
  });
