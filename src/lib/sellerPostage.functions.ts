import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

/** Seller: the postage this seller owes, itemized. Amounts already released are kept first, so the page is current. */
export const getMyPostageFn = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { collectSellerPostage, readMyPostage } = await import("./sellerPostage.server");
    await collectSellerPostage(supabaseAdmin, context.userId, `view:${context.userId}:${crypto.randomUUID()}`);
    return readMyPostage(context.supabase, supabaseAdmin, context.userId);
  });

/** Seller: dispute one of their own postage charges inside the dispute time. The seller is always the verified caller. */
export const disputeMyPostageFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ chargeId: z.string().uuid(), note: z.string().trim().min(10).max(1000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { disputeMyPostage } = await import("./sellerPostage.server");
    return disputeMyPostage(context.supabase, data.chargeId, data.note);
  });

/** Owner and Admins: collection status, totals and charges waiting for review. Null for everyone else. */
export const getPostageOverviewFn = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readPostageOverview } = await import("./sellerPostage.server");
    return readPostageOverview(context.supabase, supabaseAdmin, context.userId);
  });

/** Owner and Admins: the reviewed amount of a charge (never more than was charged); anything kept above it goes back. */
export const decidePostageFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ chargeId: z.string().uuid(), amountCents: z.number().int().min(0).max(1_000_000), note: z.string().trim().min(3).max(500) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { decidePostage } = await import("./sellerPostage.server");
    return decidePostage(context.supabase, supabaseAdmin, context.userId, data.chargeId, data.amountCents, data.note);
  });

/** Owner only: switch collection on or off and set the dispute time. */
export const setPostageSettingsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ enabled: z.boolean(), disputeHours: z.number().int().min(0).max(720), reason: z.string().trim().min(3).max(300) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { setPostageSettings } = await import("./sellerPostage.server");
    return setPostageSettings(context.supabase, supabaseAdmin, context.userId, data.enabled, data.disputeHours, data.reason);
  });
