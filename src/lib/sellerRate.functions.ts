import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** The signed-in seller's own selling rate, tier progress, history and new-seller promotion progress. */
export const getMySellingRate = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { mySellingRate } = await import("./sellerRate.server");
    try { return { ok: true as const, rate: await mySellingRate(context.userId) }; }
    catch (e) { console.error("selling rate unreadable", (e as Error).message); return { ok: false as const }; }
  });

/** Owner only: sellers' delivered sales and the tier each earns. Reads only. */
export const getOwnerSellerPricing = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { isOwner } = await import("./withdrawalMonitor.server");
    if (!(await isOwner(context.userId))) throw new Error("Only the Owner can see seller pricing.");
    const { ownerSellerPricing } = await import("./sellerRate.server");
    try { return { ok: true as const, pricing: await ownerSellerPricing() }; }
    catch (e) { console.error("seller pricing unreadable", (e as Error).message); return { ok: false as const }; }
  });
