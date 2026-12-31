import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { quoteWithdrawal } from "./withdrawalFee";
import { feeStateHere, liveProviderFees, readPayoutFeeReserve } from "./withdrawalFee.server";

/** What a withdrawal of this amount would cost and deposit right now, calculated on the server. Reads only; requests nothing. */
export const getWithdrawalQuoteFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ amountCents: z.number().int().positive(), method: z.enum(["standard", "instant"]) }).parse(d))
  .handler(async ({ data }) => {
    const state = feeStateHere(), result = quoteWithdrawal({ grossCents: data.amountCents, method: data.method, state });
    return { ...result, instantAvailable: state.instantAvailable, quotedAt: Date.now() };
  });

/** Owner only: the Seller Payout & Connect Fee Reserve, the fee policy and its switches, and Stripe's past charges as a proposal. Null for anyone else. */
export const getPayoutFeeReserveFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ environment: z.enum(["live", "sandbox"]), since: z.string().datetime().nullable(), until: z.string().datetime().nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return readPayoutFeeReserve(context.supabase, supabaseAdmin, context.userId, data, liveProviderFees);
  });
