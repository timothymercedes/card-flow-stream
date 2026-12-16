import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Staff screen for manual refund repayments. Closed unless MANUAL_REFUND_REPAYMENT_RELEASED is exactly
 * "true" and the repayment records exist. The caller's roles are read through their own session on every
 * call; the staff member's identity always comes from the verified session, never from the request.
 */
async function callerRoles(context: { supabase: { from(t: string): any }; userId: string }): Promise<string[]> {
  const { data, error } = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId);
  if (error) throw new Error("forbidden: staff role required");
  return ((data ?? []) as { role: string }[]).map((r) => String(r.role));
}
async function deps(context: { supabase: { from(t: string): any }; userId: string }) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { databaseRefundCaseStore, supabaseRefundCaseDb } = await import("@/lib/refundCaseStore.server");
  const { databaseManualRepayments } = await import("@/lib/refundManualRepayment.server");
  const { createStripeClient } = await import("@/lib/paymentClients.server");
  return {
    released: process.env["MANUAL_REFUND_REPAYMENT_RELEASED"], roles: await callerRoles(context), staffId: context.userId,
    store: databaseRefundCaseStore(supabaseRefundCaseDb(supabaseAdmin as never)), repayments: databaseManualRepayments(supabaseAdmin as never),
    stripeFor: (environment: "sandbox" | "live") => createStripeClient(environment) as never,
  };
}

export const getRepaymentQueue = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { loadRepaymentQueue } = await import("@/lib/refundRepaymentStaff.server");
    return loadRepaymentQueue(supabaseAdmin as never, { released: process.env["MANUAL_REFUND_REPAYMENT_RELEASED"], roles: await callerRoles(context), staffId: context.userId });
  });

export const recordRepayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    caseKey: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/), amountCents: z.number().int().positive().max(100_000_000),
    method: z.string().max(40), reference: z.string().max(120), sentOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), note: z.string().max(500).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { staffRecordRepayment } = await import("@/lib/refundRepaymentStaff.server");
    return staffRecordRepayment(await deps(context), { ...data, note: data.note ?? null });
  });

export const confirmRepayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ caseKey: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/) }).parse(d))
  .handler(async ({ data, context }) => {
    const { staffConfirmRepayment } = await import("@/lib/refundRepaymentStaff.server");
    return staffConfirmRepayment(await deps(context), data);
  });
