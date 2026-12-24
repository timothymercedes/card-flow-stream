import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { CartQuote } from "./cartQuote";

/** The exact itemized total the payment page will charge for one seller's part of the caller's cart. Reads only. */
export const getCartQuote = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ sellerId: z.string().uuid(), orderIds: z.array(z.string().uuid()).min(1).max(50), environment: z.enum(["sandbox", "live"]) }).parse(input))
  .handler(async ({ data, context }): Promise<CartQuote> => {
    try {
      const { assertCheckoutEnvironment } = await import("./paymentClients.server");
      assertCheckoutEnvironment(data.environment);
      const { quoteCart } = await import("./cartQuote.server");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      return await quoteCart(context.supabase, supabaseAdmin, context.userId, data);
    } catch (e) {
      console.error("cart quote failed", (e as Error)?.message);
      return { ready: false, reason: "unavailable" };
    }
  });
