import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { readShippingRecovery, setShippingRecovery } from "./shippingRecovery.server";

/** Owner and Admins: the shipping shortfall recovery switch, the dispute time and the recovery figures. Null for anyone else. */
export const getShippingRecoveryFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => readShippingRecovery(context.supabase, context.userId));
/** Owner only (the database refuses anyone else): switch recovery on or off and set the dispute time. */
export const setShippingRecoveryFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ enabled: z.boolean(), disputeWindowHours: z.number().int().min(0).max(720) }).parse(d))
  .handler(async ({ data, context }) => setShippingRecovery(context.supabase, data.enabled, data.disputeWindowHours));
