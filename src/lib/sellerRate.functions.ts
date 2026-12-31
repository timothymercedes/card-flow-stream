import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** The signed-in seller's own selling rate, tier progress, history and new-seller promotion progress. */
export const getMySellingRate = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { mySellingRate } = await import("./sellerRate.server");
    // Who pays card processing on a Marketplace or Vault sale made here, by the same rule checkout uses.
    const { marketplaceProcessingMode, FEE_RULES_RELEASE_SETTING } = await import("./processingPolicy");
    const { onLiveSite } = await import("./paymentClients.server");
    const sellerPaysProcessing = marketplaceProcessingMode(onLiveSite() ? "live" : "sandbox", process.env[FEE_RULES_RELEASE_SETTING]) === "seller_absorbed";
    try { return { ok: true as const, rate: await mySellingRate(context.userId), sellerPaysProcessing }; }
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
