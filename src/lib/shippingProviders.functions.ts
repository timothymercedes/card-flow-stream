import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { PROVIDERS } from "./shippingProviders";

const orderInput = (d: unknown) => z.object({ orderId: z.string().uuid() }).parse(d);

/** Owner and Admins: both providers' status. Spending and wallet balances are filled for the Owner only. */
export const getShippingProvidersFn = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readProvidersReport } = await import("./shippingProviders.server");
    return readProvidersReport(supabaseAdmin, context.userId);
  });

/** Owner only: switch a provider on or off for new postage. Existing orders and labels are untouched. */
export const setShippingProviderFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ provider: z.enum(PROVIDERS), enabled: z.boolean(), reason: z.string().trim().min(3).max(300) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { setProviderEnabled } = await import("./shippingProviders.server");
    return setProviderEnabled(context.supabase, supabaseAdmin, context.userId, data.provider, data.enabled, data.reason);
  });

/** Seller: whether prepaid envelope postage can be printed here, and whether it is test postage. */
export const envelopePostageAccessFn = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { envelopePostageAccess } = await import("./shippingProviders.server");
    return envelopePostageAccess(supabaseAdmin, context.userId);
  });

const envelopeInput = (d: unknown) => z.object({
  orderId: z.string().uuid(), weightOz: z.number().positive().max(16), lengthIn: z.number().positive().max(20),
  heightIn: z.number().positive().max(20), thicknessIn: z.number().positive().max(2), rigid: z.boolean(),
  withOrderIds: z.array(z.string().uuid()).max(19).optional(), returnAddressId: z.string().uuid().optional(),
}).parse(d);

/** Only the seller's own order and recorded packaging choice, never guessed flexibility. */
export const envelopePackageDefaultsFn = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator(orderInput)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: order, error } = await supabaseAdmin.from("orders").select("listing_id,shipping_settings_snapshot").eq("id", data.orderId).eq("seller_id", context.userId).maybeSingle();
    if (error || !order) return { stiff: null as boolean | null };
    if (order.listing_id) {
      const { data: listing } = await supabaseAdmin.from("listings").select("product_details").eq("id", order.listing_id).maybeSingle();
      const v = (listing?.product_details as Record<string, unknown> | null)?.["envelope_stiff"];
      return { stiff: typeof v === "boolean" ? v : null };
    }
    const method = (order.shipping_settings_snapshot as Record<string, unknown> | null)?.["shipping_method"];
    return { stiff: method === "Stiff envelope" ? true : null };
  });

/** Seller: the real letter postage price for this envelope before anything is bought. */
export const quoteEnvelopePostageFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(envelopeInput)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { quoteEnvelopePostage } = await import("./shippingProviders.server");
    return quoteEnvelopePostage(supabaseAdmin, context.userId, data);
  });

/** Seller: print prepaid USPS letter postage for an envelope order. The seller is always the verified caller. */
export const buyEnvelopePostageFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(envelopeInput)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { buyEnvelopePostage } = await import("./shippingProviders.server");
    return buyEnvelopePostage(supabaseAdmin, context.userId, data);
  });

/** Which of the caller's own orders already have envelope postage printed, so the order's shipping steps show it. Reads only. */
export const envelopePostagePrintedFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ orderIds: z.array(z.string().uuid()).max(100) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { envelopePostagePrinted } = await import("./shippingProviders.server");
    return envelopePostagePrinted(supabaseAdmin, context.userId, data.orderIds);
  });

/** Which of the caller's own orders had their label file opened or saved, so "Print & Attach Label" rests on a record. Reads only. */
export const labelFilesOpenedFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ orderIds: z.array(z.string().uuid()).max(100) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { labelFilesOpened } = await import("./shippingProviders.server");
    return labelFilesOpened(supabaseAdmin, context.userId, data.orderIds);
  });

export const reprintEnvelopePostageFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(orderInput)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { reprintEnvelopePostage } = await import("./shippingProviders.server");
    return reprintEnvelopePostage(supabaseAdmin, context.userId, data.orderId);
  });

export const refundEnvelopePostageFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(orderInput)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { refundEnvelopePostage } = await import("./shippingProviders.server");
    return refundEnvelopePostage(supabaseAdmin, context.userId, data.orderId);
  });

/** Seller: the same buyer's other open envelope orders that may share this order's envelope and its one postage. */
export const envelopeBundleMatesFn = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).inputValidator(orderInput)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { envelopeBundleMates } = await import("./shippingProviders.server");
    return envelopeBundleMates(supabaseAdmin, context.userId, data.orderId);
  });
