import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { readShippingReserve } from "./shippingReserve.server";

/** Owner only: the Shipping Reserve lines, balances and history for a date range, from the shipping ledger. Null for anyone else.
 *  Read-only on purpose: shipping money is protected, so no server function here withdraws it or switches withdrawals. */
export const getShippingReserveFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ since: z.string().datetime().nullable(), until: z.string().datetime().nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return readShippingReserve(context.supabase, supabaseAdmin, context.userId, data);
  });
