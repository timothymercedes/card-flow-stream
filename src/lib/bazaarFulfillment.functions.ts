import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { fulfillmentView, type FulfillmentView } from "./bazaarFulfillmentView";

// Owner only. Every read and change runs as the signed-in member, so the database decides who the Owner is and
// whether the staff code is unlocked; this file only words the answers.

const refusal = (error: { code?: string; message?: string }): string => {
  const m = String(error.message ?? "");
  if (error.code === "PGRST202") return "The database change for automatic fulfillment has not been applied yet. Nothing was changed.";
  for (const known of ["Only the Owner", "Enter your staff authorization code to continue", "Write a note of at least 10 characters", "Switch on automatic buying for at least one verified supplier first",
    "This supplier has not been verified for automatic buying in the last 7 days", "This supplier has not been verified for automatic paying in the last 7 days", "Automatic paying needs automatic buying", "This supplier is not connected"]) {
    if (m.includes(known)) return known.startsWith("Only the Owner") ? "Only the Owner can change automatic fulfillment." : `${known}.`;
  }
  if (m.includes("check constraint")) return "One of the limits is outside the allowed range. Nothing was changed.";
  return "The change could not be saved. Nothing was changed.";
};
type Saved = { ok: true } | { ok: false; message: string };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rpc = async (supabase: any, fn: string, args: Record<string, unknown>): Promise<Saved> => {
  const { error } = await supabase.rpc(fn, args);
  return error ? { ok: false, message: refusal(error) } : { ok: true };
};
const note = z.string().trim().min(10).max(300);

export const getBazaarFulfillment = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<FulfillmentView> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (context.supabase as any).rpc("owner_bazaar_fulfillment");
    if (error) return { applied: false, reason: error.code === "PGRST202" ? "not_ready" : "owner_only" };
    return fulfillmentView(data);
  });

/** Only a successful existing Owner projection permits the privileged aggregate; no costs or records leave this endpoint. */
export const getBazaarExceptionCount = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{count: number | null; error: boolean}> => {
    const allowed = await (context.supabase as any).rpc("owner_bazaar_fulfillment");
    if (allowed.error || !allowed.data) return {count:null,error:true};
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const result = await (supabaseAdmin as any).from("bazaar_fulfillment_exceptions").select("id",{head:true,count:"exact"}).is("resolved_at",null);
    return {count:result.error ? null : result.count,error:!!result.error};
  });

export const setBazaarFulfillment = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ on: z.boolean(), perOrderLimitCents: z.number().int().min(100).max(100_000), dailyLimitCents: z.number().int().min(100).max(1_000_000),
    maxCostIncreaseBps: z.number().int().min(0).max(5000), maxCostIncreaseCents: z.number().int().min(0).max(100_000), minProfitBps: z.number().int().min(0).max(9000), minProfitCents: z.number().int().min(0).max(100_000), note }).parse(i))
  .handler(async ({ data, context }) => rpc(context.supabase, "owner_set_bazaar_fulfillment_limits", { _auto: data.on, _per_order_limit_cents: data.perOrderLimitCents, _daily_limit_cents: data.dailyLimitCents,
    _max_cost_increase_bps: data.maxCostIncreaseBps, _max_cost_increase_cents: data.maxCostIncreaseCents, _min_profit_bps: data.minProfitBps, _min_profit_cents: data.minProfitCents, _note: data.note }));

export const pauseBazaarFulfillment = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ paused: z.boolean(), note }).parse(i))
  .handler(async ({ data, context }) => rpc(context.supabase, "owner_pause_bazaar_fulfillment", { _paused: data.paused, _note: data.note }));

export const setBazaarSupplierAutomation = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ supplierId: z.string().uuid(), autoOrder: z.boolean(), autoPay: z.boolean(), note }).parse(i))
  .handler(async ({ data, context }) => rpc(context.supabase, "owner_set_bazaar_supplier_automation", { _supplier_id: data.supplierId, _auto_order: data.autoOrder, _auto_pay: data.autoPay, _note: data.note }));

export const resolveBazaarException = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ exceptionId: z.number().int().positive(), retry: z.boolean(), note }).parse(i))
  .handler(async ({ data, context }) => rpc(context.supabase, "owner_resolve_bazaar_exception", { _exception_id: data.exceptionId, _note: data.note, _retry: data.retry }));

/** Owner only: asks the supplier whether it can take orders and payment (nothing is ordered or paid) and records the answer. */
export const checkBazaarSupplierCapability = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ supplierId: z.string().uuid() }).parse(i))
  .handler(async ({ data, context }): Promise<Saved> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const owner = await (context.supabase as any).rpc("has_role", { _user_id: context.userId, _role: "owner" });
    if (owner.error || owner.data !== true) return { ok: false, message: "Only the Owner can check a supplier." };
    const { checkBazaarSupplier } = await import("./bazaarAutoFulfill.server");
    const result = await checkBazaarSupplier(data.supplierId);
    return "error" in result ? { ok: false, message: result.error } : { ok: true };
  });
