import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { canLookupOrders, normalizeOrderFragment } from "./orderLookup";

export type OrderLookupRow = {
  kind: "marketplace" | "bazaar";
  id: string;
  orderNumber: string;
  title: string;
  amountCents: number;
  status: string;
  paymentStatus: string | null;
  shippingStatus: string | null;
  tracking: string | null;
  createdAt: string;
  buyer: string | null;
  seller: string | null;
};

/** Any assigned staff role can find an order by the last digits a member reads out. Every search is audit-logged. */
export const lookupOrders = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ q: z.string().max(40) }).parse(d))
  .handler(async ({ data, context }): Promise<{ rows: OrderLookupRow[]; error?: string }> => {
    const term = normalizeOrderFragment(data.q);
    if (!term) return { rows: [], error: "Type at least 4 characters of the order number." };
    const { data: roles, error: rErr } = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId);
    if (rErr || !canLookupOrders((roles ?? []).map((r) => r.role))) throw new Error("Staff access required.");
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const [m, b] = await Promise.all([
      db.from("orders").select("id,order_number,title,amount,status,payment_status,shipping_status,tracking_number,created_at,buyer_id,seller_id").ilike("order_number", `%${term}`).order("created_at", { ascending: false }).limit(15),
      db.from("bazaar_orders").select("id,order_number,status,total_cents,created_at,buyer_id").ilike("order_number", `%${term}`).order("created_at", { ascending: false }).limit(15),
    ]);
    if (m.error || b.error) { console.error("order lookup", m.error ?? b.error); return { rows: [], error: "Search is unavailable right now." }; }
    const ids = [...new Set([...(m.data ?? []).flatMap((o) => [o.buyer_id, o.seller_id]), ...(b.data ?? []).map((o) => o.buyer_id)].filter(Boolean) as string[])];
    const names = new Map<string, string>();
    if (ids.length) {
      const { data: profs } = await db.from("profiles").select("id,username").in("id", ids);
      for (const p of profs ?? []) names.set(p.id, p.username);
    }
    const rows: OrderLookupRow[] = [
      ...(m.data ?? []).map((o) => ({ kind: "marketplace" as const, id: o.id, orderNumber: o.order_number ?? o.id.slice(0, 8), title: o.title ?? "Order", amountCents: Math.round(Number(o.amount ?? 0) * 100), status: o.status, paymentStatus: o.payment_status, shippingStatus: o.shipping_status, tracking: o.tracking_number, createdAt: o.created_at, buyer: names.get(o.buyer_id) ?? null, seller: o.seller_id ? names.get(o.seller_id) ?? null : null })),
      ...(b.data ?? []).map((o) => ({ kind: "bazaar" as const, id: o.id, orderNumber: o.order_number, title: "PB Bazaar order", amountCents: o.total_cents ?? 0, status: o.status, paymentStatus: null, shippingStatus: null, tracking: null, createdAt: o.created_at, buyer: o.buyer_id ? names.get(o.buyer_id) ?? null : null, seller: "PB Bazaar" })),
    ];
    await (db.from("admin_action_log") as any).insert({ admin_id: context.userId, action: "order.lookup", target_table: "orders", reason: `search "${term}" → ${rows.length} result(s)` });
    return { rows };
  });
