import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { readShippingReserve, requestShippingReserveWithdrawal, setShippingReserveWithdrawals } from "./shippingReserve.server";

/** Owner only: the Shipping Reserve lines, balances, withdrawals and audit history for a date range. Null for anyone else. */
export const getShippingReserveFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ since: z.string().datetime().nullable(), until: z.string().datetime().nullable() }).parse(d))
  .handler(async ({ data, context }) => readShippingReserve(context.supabase, context.userId, data));
/** Owner only (the database refuses anyone else): allow or stop Shipping Reserve withdrawals. */
export const setShippingReserveWithdrawalsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ enabled: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => setShippingReserveWithdrawals(context.supabase, data.enabled));
/** Owner only: ask to withdraw reconciled shipping funds. The database checks the switch and the available amount again. */
export const requestShippingReserveWithdrawalFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ amountCents: z.number().int().positive().max(10_000_000_00), destination: z.enum(["platform_bank", "owner_personal"]), notes: z.string().trim().max(500).nullable() }).parse(d))
  .handler(async ({ data, context }) => requestShippingReserveWithdrawal(context.supabase, data));
