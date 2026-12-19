import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { readShippingFunds } from "./shippingFunds.server";

/** Owner only: where each order's shipping money stands. Null for anyone else. Read-only. */
export const getShippingFundsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ since: z.string().datetime().nullable(), until: z.string().datetime().nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return readShippingFunds(context.supabase, supabaseAdmin, context.userId, data);
  });
