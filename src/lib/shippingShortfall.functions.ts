import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { disputeMyShippingShortfall, readMyShippingShortfalls } from "./shippingShortfall.server";

/** A seller's own shipping cost differences. Runs with the caller's own session, never a privileged one. */
export const getMyShippingShortfallsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => readMyShippingShortfalls(context.supabase as any, context.userId));
export const disputeShippingShortfallFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ orderId: z.string().uuid(), note: z.string().trim().min(10).max(1000) }).parse(d))
  .handler(async ({ data, context }) => disputeMyShippingShortfall(context.supabase as any, data.orderId, data.note));
