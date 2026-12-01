import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

const input = (d: unknown) => z.object({ orderId: z.string().uuid() }).parse(d);

/** Seller: mark an untracked envelope as mailed. The caller is always the verified seller. */
export const markEnvelopeMailedFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { markEnvelopeMailed } = await import("./envelopeRelease.server");
    return markEnvelopeMailed(supabaseAdmin, context.userId, data.orderId);
  });

/** Buyer: confirm an untracked envelope arrived. The caller is always the verified buyer. */
export const confirmEnvelopeReceivedFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { confirmEnvelopeReceived } = await import("./envelopeRelease.server");
    return confirmEnvelopeReceived(supabaseAdmin, context.userId, data.orderId);
  });
