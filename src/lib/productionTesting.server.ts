// Server side of restricted production testing. The switch and the limits are read from the database every time;
// anything unreadable means closed. Limits are decided by one database step that takes requests one at a time.
import { productionTestRefusal } from "./productionTesting";

/** Is production testing switched on by the Owner right now? Any failure answers no. */
export async function productionTestingEnabled(): Promise<boolean> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as any).from("production_test_settings").select("enabled").maybeSingle();
    return !error && data?.enabled === true;
  } catch { return false; }
}

export type ProductionTestRequest = { buyerId: string; sellerId: string; kind: "marketplace" | "live_auction"; orderIds: string[]; merchCents: number; totalCents: number; key: string };

/** Asks the database whether this real test payment fits every limit and records it. A refusal comes back as a sentence for the buyer. */
export async function reserveProductionTest(r: ProductionTestRequest): Promise<{ ok: true; id: string } | { ok: false; message: string; reason: string }> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as any).rpc("production_test_reserve", { _buyer: r.buyerId, _seller: r.sellerId, _kind: r.kind, _order_ids: r.orderIds, _merch: r.merchCents, _total: r.totalCents, _key: r.key });
    const d = data as { ok?: boolean; id?: string; reason?: string; limit_cents?: number; used_cents?: number } | null;
    if (error || !d) return { ok: false, reason: "unconfirmed", message: productionTestRefusal("unconfirmed") };
    if (d.ok === true && d.id) return { ok: true, id: d.id };
    return { ok: false, reason: d.reason ?? "unconfirmed", message: productionTestRefusal(d.reason ?? "unconfirmed", d.limit_cents, d.used_cents) };
  } catch { return { ok: false, reason: "unconfirmed", message: productionTestRefusal("unconfirmed") }; }
}

/** The payment was never started, so its amount stops counting. A paid payment is never released (the database refuses). */
export async function releaseProductionTest(key: string, why: string): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await (supabaseAdmin as any).rpc("production_test_release", { _key: key, _why: why });
  } catch { /* an unreleased attempt stops counting by itself after 35 minutes */ }
}
