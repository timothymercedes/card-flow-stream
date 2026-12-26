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
      testMode: easyPostKey(process.env)?.mode !== "production",
      logEvent: async (orderId, message, raw) => {
        const { error } = await supabaseAdmin.from("shipment_events").insert({ order_id: orderId, source: "seller_tracking_registration", message, raw } as any);
        if (error) console.error("[orderTracking] event log failed", error.message);
      },
    }, context.userId, data.orderId);
  });
