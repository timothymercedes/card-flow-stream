import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { parseTrendWeights, rankTrending, type TrendCandidate, type TrendSignal, type TrendingProduct } from "./trending";

export type RecentlySoldItem = { ref: string; title: string; imageUrl: string | null; priceCents: number; soldAt: string; channel: string; category: string | null; condition: string | null };
const CHANNELS = ["marketplace", "live", "pb_store", "bazaar", "vault"] as const;

/**
 * Platform-wide Recently Sold. Reads only the reviewed public list (never the order tables). Until that list
 * is switched on in the database the answer is "not available", never an empty list presented as "no sales".
 */
export const getRecentlySold = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) => z.object({ channel: z.enum(CHANNELS).optional(), category: z.string().trim().max(60).optional(), limit: z.number().int().min(1).max(48).optional() }).parse(i ?? {}))
  .handler(async ({ data }): Promise<{ available: boolean; items: RecentlySoldItem[] }> => {
    const { callerClient } = await import("./vaultPublic.server");
    const { db } = callerClient(null);
    const { data: rows, error } = await db.rpc("get_public_recently_sold_v2", { _limit: data.limit ?? 12, _channel: data.channel ?? null, _category: data.category ?? null });
    if (error) return { available: false, items: [] };
    return { available: true, items: ((rows ?? []) as Array<Record<string, unknown>>).map((r) => ({
      ref: String(r["sale_ref"]), title: String(r["title"] ?? ""), imageUrl: typeof r["image_url"] === "string" ? r["image_url"] : null,
      priceCents: Number(r["sold_price_cents"] ?? 0), soldAt: String(r["sold_at"] ?? ""), channel: String(r["channel"] ?? ""),
      category: typeof r["category"] === "string" ? r["category"] : null, condition: typeof r["item_condition"] === "string" ? r["item_condition"] : null,
    })) };
  });

/**
 * Platform-wide Trending. The server gathers genuine engagement (who bid, offered, saved or bought) and
 * returns only the ranked products; nobody's activity or identity leaves the server.
 */
export const getTrendingProducts = createServerFn({ method: "GET" }).handler(async (): Promise<{ ok: boolean; items: TrendingProduct[] }> => {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabaseAdmin as any;
    const nowMs = Date.now(), weights = parseTrendWeights(process.env["TRENDING_WEIGHTS"]);
    const since = new Date(nowMs - weights.windowHours * 3_600_000).toISOString(), nowIso = new Date(nowMs).toISOString();
    const { data: listings, error } = await db.from("listings")
      .select("id,title,image_url,price,buy_now_price,current_bid,seller_id,channel,visibility,closed_at,expires_at,is_demo,auction_status,vault_card_id")
      .in("channel", ["marketplace", "pb_store"]).eq("visibility", "public").eq("is_demo", false).is("closed_at", null).gt("expires_at", nowIso)
      .not("auction_status", "in", "(draft,private,cancelled)").order("created_at", { ascending: false }).limit(400);
    if (error) return { ok: false, items: [] };
    const ids = ((listings ?? []) as Array<{ id: string }>).map((l) => l.id);
    const signals = new Map<string, TrendSignal[]>();
    const add = (key: string, s: TrendSignal) => { const list = signals.get(key); if (list) list.push(s); else signals.set(key, [s]); };
    if (ids.length) {
      const [bids, saves, offers, orders] = await Promise.all([
        db.from("listing_bids").select("listing_id,user_id,created_at").in("listing_id", ids).gte("created_at", since).order("created_at", { ascending: false }).limit(5000),
        db.from("listing_favorites").select("listing_id,user_id,created_at").in("listing_id", ids).gte("created_at", since).order("created_at", { ascending: false }).limit(5000),
        db.from("offers").select("listing_id,buyer_id,created_at,status").in("listing_id", ids).gte("created_at", since).neq("status", "cancelled").order("created_at", { ascending: false }).limit(5000),
        db.from("orders").select("listing_id,buyer_id,paid_at").in("listing_id", ids).eq("payment_status", "paid").neq("status", "cancelled").gte("paid_at", since).order("paid_at", { ascending: false }).limit(5000),
      ]);
      for (const r of (bids.data ?? []) as Array<{ listing_id: string; user_id: string; created_at: string }>) add(r.listing_id, { kind: "bid", actorId: r.user_id, at: r.created_at });
      for (const r of (saves.data ?? []) as Array<{ listing_id: string; user_id: string; created_at: string }>) add(r.listing_id, { kind: "heart", actorId: r.user_id, at: r.created_at });
      for (const r of (offers.data ?? []) as Array<{ listing_id: string; buyer_id: string; created_at: string }>) add(r.listing_id, { kind: "offer", actorId: r.buyer_id, at: r.created_at });
      for (const r of (orders.data ?? []) as Array<{ listing_id: string; buyer_id: string; paid_at: string }>) add(r.listing_id, { kind: "purchase", actorId: r.buyer_id, at: r.paid_at });
    }
    const candidates: TrendCandidate[] = ((listings ?? []) as Array<Record<string, unknown>>).map((l) => ({
      id: String(l["id"]), source: l["channel"] === "pb_store" ? "pb_store" : l["vault_card_id"] ? "vault" : "marketplace", title: String(l["title"] ?? "Item"),
      imageUrl: typeof l["image_url"] === "string" ? l["image_url"] : null, ownerId: typeof l["seller_id"] === "string" ? l["seller_id"] : null,
      href: { to: "/market/$id", params: { id: String(l["id"]) } },
      priceCents: Math.round(Number(l["current_bid"] || l["buy_now_price"] || l["price"] || 0) * 100) || null,
      // A Vault item on sale is a public listing here; unlisted Vault items join once hearts are switched on.
      available: true, visibility: "public", acceptsOffers: true, signals: signals.get(String(l["id"])) ?? [],
    }));
    // Live: shows that are on air now, ranked by the people bidding in them.
    const { data: shows } = await db.from("live_streams").select("id,title,thumbnail_url,seller_id").eq("status", "live").eq("is_private", false).eq("is_demo", false).limit(50);
    const showIds = ((shows ?? []) as Array<{ id: string }>).map((s) => s.id);
    if (showIds.length) {
      const { data: liveBids } = await db.from("live_bids").select("stream_id,bidder_id,created_at").in("stream_id", showIds).gte("created_at", new Date(nowMs - 6 * 3_600_000).toISOString()).limit(5000);
      const byShow = new Map<string, TrendSignal[]>();
      for (const b of (liveBids ?? []) as Array<{ stream_id: string; bidder_id: string; created_at: string }>) { const s: TrendSignal = { kind: "bid", actorId: b.bidder_id, at: b.created_at }; const list = byShow.get(b.stream_id); if (list) list.push(s); else byShow.set(b.stream_id, [s]); }
      for (const s of (shows ?? []) as Array<Record<string, unknown>>) candidates.push({
        id: `live:${String(s["id"])}`, source: "live", title: String(s["title"] ?? "Live show"), imageUrl: typeof s["thumbnail_url"] === "string" ? s["thumbnail_url"] : null,
        ownerId: typeof s["seller_id"] === "string" ? s["seller_id"] : null, href: { to: "/live/$id", params: { id: String(s["id"]) } }, priceCents: null,
        available: true, visibility: "public", signals: byShow.get(String(s["id"])) ?? [],
      });
    }
    // PB Bazaar: real paid orders only (its orders are test payments today, so it has no genuine signal yet).
    const { data: bz } = await db.from("bazaar_order_items").select("product_id,title,image_url,unit_price_cents,bazaar_orders!inner(buyer_id,paid_at,environment,status)")
      .eq("bazaar_orders.environment", "live").not("bazaar_orders.paid_at", "is", null).gte("bazaar_orders.paid_at", since).limit(2000);
    const bazaar = new Map<string, TrendCandidate>();
    for (const r of (bz ?? []) as Array<Record<string, unknown>>) {
      const o = r["bazaar_orders"] as { buyer_id: string; paid_at: string; status: string } | null;
      if (!o || ["canceled", "payment_failed", "expired", "pending_payment"].includes(o.status)) continue;
      const pid = String(r["product_id"]);
      const c = bazaar.get(pid) ?? { id: `bazaar:${pid}`, source: "bazaar" as const, title: String(r["title"] ?? "Product"), imageUrl: typeof r["image_url"] === "string" ? r["image_url"] : null, ownerId: null,
        href: { to: "/bazaar/products/$id" as const, params: { id: pid } }, priceCents: Number(r["unit_price_cents"] ?? 0) || null, available: true, visibility: "public" as const, signals: [] };
      c.signals.push({ kind: "purchase", actorId: o.buyer_id, at: o.paid_at });
      bazaar.set(pid, c);
    }
    if (bazaar.size) {
      const { data: live } = await db.from("bazaar_products").select("id").in("id", [...bazaar.keys()]).eq("status", "published");
      const published = new Set(((live ?? []) as Array<{ id: string }>).map((p) => p.id));
      for (const [pid, c] of bazaar) if (published.has(pid)) candidates.push(c);
    }
    // Accounts under an active suspension never count towards Trending. If this read fails, Trending
    // is withheld rather than shown with their activity included.
    const actors = [...new Set(candidates.flatMap((c) => c.signals.map((s) => s.actorId)).filter((id): id is string => !!id))];
    const ignored = new Set<string>();
    for (let i = 0; i < actors.length; i += 200) {
      const { data: held, error: heldError } = await db.from("user_suspensions").select("user_id,expires_at").in("user_id", actors.slice(i, i + 200)).eq("active", true);
      if (heldError) return { ok: false, items: [] };
      for (const h of (held ?? []) as Array<{ user_id: string; expires_at: string | null }>) if (!h.expires_at || Date.parse(h.expires_at) > nowMs) ignored.add(h.user_id);
    }
    return { ok: true, items: rankTrending(candidates, weights, nowMs, 50, ignored) };
  } catch (e) {
    console.error("trending failed", e);
    return { ok: false, items: [] };
  }
});
