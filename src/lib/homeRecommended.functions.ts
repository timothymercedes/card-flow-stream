import { createServerFn } from "@tanstack/react-start";

export type HomeBazaarPick = { id: string; title: string; imageUrl: string | null; department: string | null; priceCents: number };

/**
 * Newest published PB Bazaar products that can be bought right now, for Home recommendations.
 * Always read as a signed-out shopper, so drafts and supplier details can never appear, whoever asks.
 */
export const getHomeBazaarPicks = createServerFn({ method: "GET" }).handler(async (): Promise<{ ok: boolean; items: HomeBazaarPick[] }> => {
  try {
    const { callerClient } = await import("./vaultPublic.server");
    const { db } = callerClient(null);
    const { data: products, error } = await db.from("bazaar_products").select("id,title,department,images,created_at,bazaar_stores!inner(status)")
      .eq("status", "published").eq("bazaar_stores.status", "active").order("created_at", { ascending: false }).limit(24);
    if (error) return { ok: false, items: [] };
    const rows = (products ?? []) as Array<{ id: string; title: string; department: string | null; images: unknown }>;
    if (!rows.length) return { ok: true, items: [] };
    const { data: variants, error: vErr } = await db.rpc("bazaar_public_variant_availability", { _product_ids: rows.map((r) => r.id) });
    if (vErr) return { ok: false, items: [] };
    const cheapest = new Map<string, number>();
    for (const v of (variants ?? []) as Array<{ product_id: string; price_cents: number; available: boolean }>) {
      if (!v.available || !(v.price_cents > 0)) continue;
      cheapest.set(v.product_id, Math.min(cheapest.get(v.product_id) ?? Infinity, v.price_cents));
    }
    return { ok: true, items: rows.flatMap((r) => {
      const priceCents = cheapest.get(r.id);
      if (priceCents === undefined) return [];
      const first = Array.isArray(r.images) ? r.images.find((u): u is string => typeof u === "string" && u.startsWith("https://")) : undefined;
      return [{ id: r.id, title: r.title, imageUrl: first ?? null, department: r.department, priceCents }];
    }) };
  } catch { return { ok: false, items: [] }; }
});
