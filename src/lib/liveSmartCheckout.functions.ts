import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const Stream = z.object({ streamId: z.string().uuid() });

/** The buyer's own Smart Checkout view for one show: consent, wins, holds and the running authorized balance. */
export const getMyLiveCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => Stream.parse(d))
  .handler(async ({ data, context }) => (await import("./liveSmartCheckout.server")).buyerView(context.userId, data.streamId));

/** Records the buyer's informed consent for this show with the saved card it covers. Nothing is held or charged. */
export const acceptLiveCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => Stream.extend({ paymentMethodId: z.string().uuid().optional(), agreed: z.literal(true) }).parse(d))
  .handler(async ({ data, context }) => {
    try { return { ok: true as const, ...(await (await import("./liveSmartCheckout.server")).recordConsent(context.userId, data.streamId, data.paymentMethodId)) }; }
    catch (e) { return { ok: false as const, message: (e as Error).message }; }
  });

/** After the buyer completed their bank's verification on screen. The provider decides; the app only records a confirmed hold. */
export const confirmLiveCheckoutBankCheck = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ orderId: z.string().uuid(), paymentIntentId: z.string().regex(/^pi_[A-Za-z0-9]+$/) }).parse(d))
  .handler(async ({ data, context }) => (await import("./liveSmartCheckout.server")).confirmAuthenticatedHold({ orderId: data.orderId, userId: context.userId, paymentIntentId: data.paymentIntentId }));

/** The host's private payment status for their own show. */
export const getHostLiveCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => Stream.parse(d))
  .handler(async ({ data, context }) => {
    const m = await import("./liveSmartCheckout.server");
    if (!(await m.smartCheckoutOn())) return { on: false as const, buyers: [] };
    return { on: true as const, ...(await m.hostView(context.userId, data.streamId)) };
  });
