/**
 * Pre-B queue actions: Buy Now (holds the item and creates an awaiting_payment
 * order; only verified payment marks it sold), and Make Offer (writes a
 * pending row to queue_offers for the host to review).
 *
 * Both run as the authenticated user (RLS-respecting).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const buyNowQueueItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ queueItemId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: buyer } = await supabase.from("profiles").select("username").eq("id", userId).maybeSingle();
    // Holds the item and creates (or reuses) one awaiting_payment order atomically.
    // The item becomes SOLD only when the signed Stripe webhook marks that order paid.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: orderId, error } = await supabaseAdmin.rpc("queue_buy_now_reserve" as any, {
      _item: data.queueItemId, _buyer: userId, _ship_name: (buyer as any)?.username || "",
    });
    if (error) throw new Error(error.message);
    return { orderId: orderId as unknown as string, reserved: true };
  });

export const makeQueueOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({
      queueItemId: z.string().uuid(),
      amount: z.number().positive().max(1_000_000),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: item } = await supabase
      .from("auction_queue")
      .select("id, host_id, sold_to, min_offer")
      .eq("id", data.queueItemId)
      .maybeSingle();
    if (!item) throw new Error("Item not found");
    if ((item as any).sold_to) throw new Error("Item already sold");
    if (item.host_id === userId) throw new Error("You can't offer on your own item");

    const min = Number((item as any).min_offer || 0);
    if (min > 0 && data.amount < min) throw new Error(`Minimum offer is $${min}`);

    const { data: buyer } = await supabase.from("profiles").select("username").eq("id", userId).maybeSingle();

    // Retained entry point uses the same saved-card/ownership engine as the inbox.
    const { createOffer } = await import("./createOffer.functions");
    await createOffer({ data });
    return { ok: true };
  });

export const acceptQueueOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ offerId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: offer } = await supabase
      .from("queue_offers" as any)
      .select("*, auction_queue!inner(host_id, title, image_url, stream_id, sold_to)")
      .eq("id", data.offerId)
      .maybeSingle();
    if (!offer) throw new Error("Offer not found");
    const aq: any = (offer as any).auction_queue;
    if (aq.host_id !== userId) throw new Error("Only the host can accept offers");
    if (aq.sold_to) throw new Error("Item already sold");

    const { acceptOffer } = await import("./offers.functions");
    await acceptOffer({ data });

    return { ok: true, buyerId: (offer as any).buyer_id, amount: (offer as any).amount };
  });
