import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { loadShippingProfiles, saveShippingProfiles } from "./shippingProfiles.server";

/** The signed-in seller's saved shipping profiles and where they are assigned. */
export const getMyShippingProfiles = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  .handler(async ({ context }) => loadShippingProfiles(context.supabase as any, context.userId));

/** Saves the whole list for the verified caller. Every value is checked on the server; one bad profile refuses the save. */
export const saveMyShippingProfiles = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ profiles: z.array(z.record(z.string(), z.unknown())).max(20), assignments: z.record(z.string(), z.unknown()) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return saveShippingProfiles(supabaseAdmin as any, context.userId, data);
  });
