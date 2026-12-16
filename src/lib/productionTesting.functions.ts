import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { liveSalesAccess, liveSellerSalesOpen } from "./paymentConfirmation";
import type { ProductionTestSettings } from "./productionTesting";

export type ProductionTester = { user_id: string; username: string | null; added_at: string; staff_role: string | null; usedTodayCents: number };
export type ProductionTransaction = {
  id: string; createdAt: string; kind: "marketplace" | "live_auction"; buyer: string | null; seller: string | null; merchCents: number; totalCents: number;
  state: "paid" | "refunded" | "awaiting_payment" | "not_started" | "abandoned";
  orders: { id: string; number: string | null; title: string; paymentStatus: string; status: string; shippingStatus: string | null; tracking: string | null; labelCostCents: number | null; labelBought: boolean; refundedCents: number; taxCents: number; payoutPaid: boolean }[];
};
type Refused = { ok: false; reason: "owner" | "code" | "unavailable" };

/** Owner only, after the personal staff code (the database refuses everyone else): switch, limits, testers, use and every real test payment. */
export const getProductionTesting = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc("production_test_overview" as never);
    if (error || !data) {
      const m = (error as { message?: string } | null)?.message ?? "";
      return { ok: false, reason: /staff access code/i.test(m) ? "code" : /Owner access/i.test(m) ? "owner" : "unavailable" } as Refused;
    }
    const o = data as unknown as { settings: ProductionTestSettings; used_overall_cents: number; used_today: { user_id: string; cents: number }[]; history: { id: number; actor: string | null; enabled: boolean; max_merch_cents: number; max_total_cents: number; daily_tester_cents: number; overall_budget_cents: number; note: string | null; created_at: string }[] };
    const list = await context.supabase.rpc("live_test_accounts_list");
    const accounts = ((list.data as unknown as { accounts?: { user_id: string; username: string | null; added_at: string; staff_role: string | null }[] } | null)?.accounts ?? []);
    const today = new Map(o.used_today.map((u) => [u.user_id, Number(u.cents)]));
    // The Owner check passed in the database above; the records below are server-only and read with the server's own access.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const res = await db.from("production_test_reservations").select("id,buyer_id,seller_id,kind,order_ids,merch_cents,total_cents,released_at,created_at").order("created_at", { ascending: false }).order("id", { ascending: false }).limit(200);
    const rows = (res.data ?? []) as any[];
    const orderIds = [...new Set(rows.flatMap((r) => r.order_ids as string[]))];
    const people = [...new Set(rows.flatMap((r) => [r.buyer_id, r.seller_id]))];
    const [orders, profiles] = await Promise.all([
      orderIds.length ? db.from("orders").select("id,order_number,title,payment_status,status,shipping_status,tracking_number,label_cost_cents,label_purchased_at,refunded_amount,tax_cents,payout_paid_at").in("id", orderIds) : { data: [] },
      people.length ? db.from("profiles").select("id,username").in("id", people) : { data: [] },
    ]);
    const orderOf = new Map(((orders.data ?? []) as any[]).map((x) => [x.id, x]));
    const nameOf = new Map(((profiles.data ?? []) as any[]).map((p) => [p.id, p.username as string | null]));
    const now = Date.now();
    const transactions: ProductionTransaction[] = rows.map((r) => {
      const own = (r.order_ids as string[]).map((id) => orderOf.get(id)).filter(Boolean);
      const paid = own.some((x) => x.payment_status === "paid"), refunded = own.some((x) => x.payment_status === "refunded");
      return {
        id: r.id, createdAt: r.created_at, kind: r.kind, buyer: nameOf.get(r.buyer_id) ?? null, seller: nameOf.get(r.seller_id) ?? null, merchCents: r.merch_cents, totalCents: r.total_cents,
        state: paid ? "paid" : refunded ? "refunded" : r.released_at ? "not_started" : now - Date.parse(r.created_at) < 35 * 60_000 ? "awaiting_payment" : "abandoned",
        orders: own.map((x) => ({ id: x.id, number: x.order_number ?? null, title: String(x.title ?? ""), paymentStatus: String(x.payment_status), status: String(x.status), shippingStatus: x.shipping_status ?? null, tracking: x.tracking_number ?? null,
          labelCostCents: x.label_cost_cents == null ? null : Number(x.label_cost_cents), labelBought: !!x.label_purchased_at, refundedCents: Math.round(Number(x.refunded_amount ?? 0) * 100), taxCents: Number(x.tax_cents ?? 0), payoutPaid: !!x.payout_paid_at })),
      };
    });
    const { currentPaymentMode } = await import("./paymentClients.server");
    let mode: "test" | "live" | null = null; try { mode = currentPaymentMode(); } catch { mode = null; }
    const carrier = process.env["SHIPPO_API_KEY"];
    return {
      ok: true as const, settings: o.settings, usedOverallCents: Number(o.used_overall_cents), history: o.history, transactions,
      testers: accounts.map((a): ProductionTester => ({ ...a, usedTodayCents: today.get(a.user_id) ?? 0 })),
      // Facts about where this page is running, so "switched on" is never mistaken for "real payments happen here".
      paymentModeHere: mode, publicSalesOpen: liveSellerSalesOpen(process.env["LIVE_SELLER_SALES_RELEASED"]),
      carrierKey: !carrier ? "missing" as const : carrier.startsWith("shippo_test_") ? "test" as const : carrier.startsWith("shippo_live_") ? "live" as const : "unknown" as const,
    };
  });

export const updateProductionTesting = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    enabled: z.boolean().optional(), note: z.string().trim().max(300).optional(),
    limits: z.object({ max_merch_cents: z.number().int(), max_total_cents: z.number().int(), daily_tester_cents: z.number().int(), overall_budget_cents: z.number().int() }).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    if (data.limits) { const { productionLimitsProblem } = await import("./productionTesting"); const problem = productionLimitsProblem(data.limits); if (problem) return { ok: false as const, message: problem }; }
    const { data: res, error } = await context.supabase.rpc("production_test_update" as never, {
      _enabled: data.enabled ?? null, _max_merch: data.limits?.max_merch_cents ?? null, _max_total: data.limits?.max_total_cents ?? null,
      _daily: data.limits?.daily_tester_cents ?? null, _overall: data.limits?.overall_budget_cents ?? null, _note: data.note ?? null } as never);
    if (error || !res) {
      const m = (error as { message?: string } | null)?.message ?? "";
      return { ok: false as const, message: /staff access code/i.test(m) ? "Enter your staff access code first." : /Owner access/i.test(m) ? "Only the Owner can change production testing." : /production_test_limits/.test(m) ? "Those limits are outside the allowed range." : "The change could not be saved. Nothing was changed." };
    }
    return { ok: true as const, settings: res as unknown as ProductionTestSettings };
  });

/** For the cart: is this purchase a REAL production test payment (real money) for this buyer and seller, right here? */
export const getRealPaymentNotice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ sellerId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    try {
      const { currentPaymentMode } = await import("./paymentClients.server");
      if (currentPaymentMode() !== "live") return { real: false as const };
      const { controlledSalesSettings } = await import("./liveTestAccounts.server");
      if (liveSalesAccess(await controlledSalesSettings(process.env), { buyerId: context.userId, sellerId: data.sellerId }) !== "controlled") return { real: false as const };
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: s } = await (supabaseAdmin as any).from("production_test_settings").select("max_merch_cents,max_total_cents,daily_tester_cents").maybeSingle();
      return { real: true as const, maxMerchCents: Number(s?.max_merch_cents ?? 0), maxTotalCents: Number(s?.max_total_cents ?? 0), dailyCents: Number(s?.daily_tester_cents ?? 0) };
    } catch { return { real: false as const }; }
  });
