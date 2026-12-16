import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
export const getOwnerSellerPreview = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { readOwnerSellerInspection } = await import("./ownerSellerPreview.server");
    return readOwnerSellerInspection(context.supabase, context.userId);
  });
