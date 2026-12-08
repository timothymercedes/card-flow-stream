import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { ReserveEntry, ReserveOverview } from "./protectionReserve";

// The Protection Reserve is Owner-only. The server checks the Owner role here, and the database checks it again
// inside every reserve function, so an administrator is refused twice.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function assertOwner(supabase: any, userId: string) {
  const { data, error } = await supabase.rpc("has_role", { _user_id: userId, _role: "owner" });
  if (error || data !== true) throw new Error("forbidden: owner role required");
}
const notOn = (e: { code?: string } | null) => !!e && (e.code === "PGRST202" || e.code === "42883");
type Fail = { ok: false; notEnabled: boolean; message: string };
const fail = (e: { code?: string; message?: string }): Fail => ({ ok: false, notEnabled: notOn(e), message: notOn(e) ? "The Protection Reserve is not switched on in the database yet." : (e.message || "That did not go through.") });

export const getReserveOverview = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await assertOwner(context.supabase, context.userId);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = context.supabase as any;
  const [o, e, h] = await Promise.all([db.rpc("owner_reserve_overview"), db.rpc("owner_reserve_entries", { _limit: 2000 }), db.rpc("owner_reserve_settings_history")]);
  if (o.error) return fail(o.error);
  return { ok: true as const, overview: o.data as ReserveOverview, entries: ((e.data ?? []) as ReserveEntry[]),
    history: ((h.data ?? []) as Array<{ id: string; changed_at: string; old_bps: number | null; new_bps: number | null; reason: string; new_active_from: string | null; old_active_from: string | null }>) };
});

export const setReserveAllocation = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ bps: z.number().int().min(0).max(10_000), reason: z.string().trim().min(3).max(500), switchOn: z.boolean().optional() }).parse(i))
  .handler(async ({ data, context }) => {
    await assertOwner(context.supabase, context.userId);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (context.supabase as any).rpc("owner_reserve_set_allocation", { _bps: data.bps, _reason: data.reason, _switch_on: data.switchOn === true });
    return error ? fail(error) : { ok: true as const, message: "Reserve setting saved. It applies to future sales only." };
  });

export const recordReserveFunding = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ amountCents: z.number().int().refine((n) => n !== 0), reference: z.string().trim().min(3).max(200), note: z.string().trim().max(500).optional() }).parse(i))
  .handler(async ({ data, context }) => {
    await assertOwner(context.supabase, context.userId);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (context.supabase as any).rpc("owner_reserve_record_funding", { _amount_cents: data.amountCents, _reference: data.reference, _note: data.note ?? null });
    return error ? fail(error) : { ok: true as const, message: "Money movement recorded." };
  });

export const recordReserveUse = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ category: z.enum(["refund", "chargeback", "fraud", "protection_program", "other"]), amountCents: z.number().int().positive(), orderId: z.string().uuid().optional(), note: z.string().trim().min(3).max(500) }).parse(i))
  .handler(async ({ data, context }) => {
    await assertOwner(context.supabase, context.userId);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (context.supabase as any).rpc("owner_reserve_record_use", { _category: data.category, _amount_cents: data.amountCents, _order_id: data.orderId ?? null, _note: data.note });
    return error ? fail(error) : { ok: true as const, message: "Use of reserve funds recorded." };
  });

export const reconcileReserve = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await assertOwner(context.supabase, context.userId);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (context.supabase as any).rpc("owner_reserve_reconcile");
  return error ? fail(error) : { ok: true as const, message: `${Number(data ?? 0)} missing commission entr${Number(data ?? 0) === 1 ? "y was" : "ies were"} added.` };
});
