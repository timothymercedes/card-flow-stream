import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const idInput = z.object({ orderId: z.string().uuid() });
const returnIdInput = z.object({ returnId: z.string().uuid() });
const released = async () => process.env["ORDER_RETURNS_RELEASED"] === "true" && (await import("./paymentClients.server")).onLiveSite();
const unavailable = () => ({ ok: false as const, error: "Returns are not switched on yet." });
const missing = (e: { code?: string; message?: string } | null | undefined) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message ?? ""));
const textError = (e: { message?: string } | null | undefined) => e?.message ?? "The return request could not be completed.";

export const getOrderReturn = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).inputValidator((d) => idInput.parse(d)).handler(async ({ data, context }) => {
  const db = context.supabase as any;
  const { data: row, error } = await db.from("order_returns").select("*").eq("order_id", data.orderId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) {
    if (missing(error)) return { released: false, row: null };
    throw new Error("The return status could not be loaded.");
  }
  return { released: await released(), row: row ?? null };
});

export const requestOrderReturn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d) => z.object({ orderId: z.string().uuid(), reason: z.string().trim().min(3).max(500) }).parse(d)).handler(async ({ data, context }) => {
  if (!await released()) return unavailable();
  const db = context.supabase as any;
  const { data: id, error } = await db.rpc("request_order_return", { _order_id: data.orderId, _reason: data.reason });
  if (error) return { ok: false as const, error: textError(error) };
  return { ok: true as const, id };
});

export const decideOrderReturn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d) => z.object({ returnId: z.string().uuid(), decision: z.enum(["approved", "declined"]), note: z.string().trim().max(500).optional() }).parse(d)).handler(async ({ data, context }) => {
  if (!await released()) return unavailable();
  const db = context.supabase as any;
  const { data: changed, error } = await db.rpc("decide_order_return", { _id: data.returnId, _decision: data.decision, _note: data.note ?? null });
  if (error) return { ok: false as const, error: textError(error) };
  if (!changed) return { ok: false as const, error: "This return was already decided." };
  if (data.decision === "approved") {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { ensureOrderReturnLabel } = await import("./orderReturnLabel.server");
    const label = await ensureOrderReturnLabel(supabaseAdmin, data.returnId);
    if (!label.ok) return { ok: true as const, labelError: label.error };
  }
  return { ok: true as const };
});

export const retryOrderReturnLabel = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d) => returnIdInput.parse(d)).handler(async ({ data, context }) => {
  if (!await released()) return unavailable();
  const db = context.supabase as any;
  const { data: row, error } = await db.from("order_returns").select("id,status").eq("id", data.returnId).maybeSingle();
  if (error || !row) return { ok: false as const, error: "Return not found." };
  if (row.status !== "approved") return { ok: false as const, error: "This return is not waiting for a label." };
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { ensureOrderReturnLabel } = await import("./orderReturnLabel.server");
  const label = await ensureOrderReturnLabel(supabaseAdmin, data.returnId);
  return label.ok ? { ok: true as const } : { ok: false as const, error: label.error };
});

export const escalateOrderReturn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d) => returnIdInput.parse(d)).handler(async ({ data, context }) => {
  if (!await released()) return unavailable();
  const db = context.supabase as any;
  const { data: changed, error } = await db.rpc("escalate_order_return", { _id: data.returnId });
  if (error) return { ok: false as const, error: textError(error) };
  // Staff phones are alerted now; the bell notice was written with the request.
  try { await (await import("./staffCaseAlerts.server")).deliverStaffCaseAlertsNow(); } catch { /* the hourly run retries */ }
  return { ok: true as const, changed: !!changed };
});
