import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { isValidHandoffCode } from "./fulfillmentRules";

/** Pickup details for the signed-in member's own orders (buyer gets the code, seller never does). */
export const getPickupHandoffsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ orderIds: z.array(z.string().uuid()).max(500) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readPickupHandoffs } = await import("./pickupHandoff.server");
    return readPickupHandoffs(supabaseAdmin, context.userId, data.orderIds);
  });

/** Seller: complete a local pickup with the buyer's code. The caller is always the verified seller. */
export const confirmPickupHandoffFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ orderId: z.string().uuid(), code: z.string().refine(isValidHandoffCode, "Enter the buyer's 6-digit pickup code.") }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { confirmPickupHandoff } = await import("./pickupHandoff.server");
    const r = await confirmPickupHandoff(supabaseAdmin, context.userId, data.orderId, data.code, Date.now());
    if (r.ok) {
      const { data: o } = await (supabaseAdmin as any).from("orders").select("buyer_id,seller_id,order_number").eq("id", data.orderId).maybeSingle();
      if (o?.buyer_id && o.seller_id === context.userId) {
        const { sendEventEmail } = await import("./eventEmails.server");
        await sendEventEmail(supabaseAdmin, o.buyer_id, "pickup", { eventId: `handover-${data.orderId}`, headline: "Your Local Pickup is complete", path: `/orders?pickup=${data.orderId}`,
          detail: "The seller confirmed the handover with your pickup code. Open your order if anything was not as described.", ...(o.order_number ? { reference: String(o.order_number) } : {}) });
      }
    }
    return r;
  });
