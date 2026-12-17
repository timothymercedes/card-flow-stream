import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const n = (v: unknown) => Number(v ?? 0) || 0;
const env = z.enum(["live", "sandbox"]);

/** Owner only (the database refuses everyone else): where the Processing Reserve stands and its latest lines. Reads only. */
export const getOwnerProcessingReserve = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ environment: env }).parse(d))
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    const [position, lines] = await Promise.all([
      db.rpc("owner_processing_reserve_position", { _environment: data.environment }),
      db.from("processing_reserve_ledger").select("id,created_at,entry_kind,amount_cents,available_at,order_id,stripe_payment_intent_id,note").eq("environment", data.environment).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(100),
    ]);
    if (position.error || !position.data) return { ok: false as const };
    const p = position.data as Record<string, unknown>;
    return {
      ok: true as const, linesRead: !lines.error,
      position: {
        collectedCents: n(p["collected_cents"]), pendingCents: n(p["pending_cents"]), availableCents: n(p["available_cents"]), expensesCents: n(p["processing_expenses_cents"]),
        refundsCents: n(p["refunds_cents"]), adjustmentsCents: n(p["adjustments_cents"]), fundingCents: n(p["owner_funding_cents"]), balanceCents: n(p["balance_cents"]),
        surplusCents: n(p["surplus_cents"]), shortfallCents: n(p["shortfall_cents"]), lines: n(p["lines"]),
      },
      lines: ((lines.data ?? []) as any[]).map((l) => ({ id: Number(l.id), at: String(l.created_at), kind: String(l.entry_kind), amountCents: n(l.amount_cents), pending: Date.parse(String(l.available_at)) > Date.now() && n(l.amount_cents) > 0, payment: (l.stripe_payment_intent_id ?? null) as string | null, note: (l.note ?? null) as string | null })),
    };
  });

/** Owner only: record funding from company revenue, or a correction. It records the decision; it moves no money. */
export const addOwnerProcessingReserveEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ environment: env, kind: z.enum(["funding", "adjustment"]), amountCents: z.number().int().min(-100_000_000).max(100_000_000).refine((v) => v !== 0), note: z.string().trim().min(10).max(500), requestId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    if (data.kind === "funding" && data.amountCents <= 0) return { ok: false as const, error: "Funding must be more than zero." };
    const { data: line, error } = await (context.supabase as any).rpc(data.kind === "funding" ? "owner_processing_reserve_fund" : "owner_processing_reserve_adjust", { _environment: data.environment, _amount_cents: data.amountCents, _note: data.note, _request_id: data.requestId });
    if (error) return { ok: false as const, error: String(error.message ?? "").includes("Only the Owner") ? "Only the Owner can change the Processing Reserve." : "The entry could not be recorded. Nothing was saved." };
    return { ok: true as const, added: line != null };
  });

/** Owner only: record settled payments in the reserve now (the daily Stripe check does the same). Records lines only; moves no money. */
export const syncOwnerProcessingReserve = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const owner = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "owner" });
    if (owner.error || owner.data !== true) return { ok: false as const, error: "Only the Owner can update the Processing Reserve." };
    try {
      const { reserveSyncDeps, syncProcessingReserve } = await import("./processingReserveSync.server");
      const result = await syncProcessingReserve(await reserveSyncDeps(), { sinceDays: 90, limit: 500 });
      return { ok: true as const, ...result };
    } catch (e) {
      console.error("processing reserve update failed", (e as Error).message);
      return { ok: false as const, error: "Payments could not be read from Stripe here. Nothing was recorded." };
    }
  });
