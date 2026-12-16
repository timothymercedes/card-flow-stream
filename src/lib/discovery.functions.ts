import { phase1ShoppingItem } from "./pbHubLaunch";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { parseTrendWeights, rankTrending, type TrendCandidate, type TrendSignal, type TrendingProduct }
 from "./trending";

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
    return { available: true, items: ((rows ?? []) as Array<Record<string, unknown>>).filter(r => phase1ShoppingItem(String(r["channel"] ?? ""))).map((r) => ({
      ref: String(r["sale_ref"]), title: String(r["title"] ?? ""), imageUrl: typeof r["image_url"] === "string" ? r["image_url"] : null,
      priceCents: Number(r["sold_price_cents"] ?? 0), soldAt: String(r["sold_at"] ?? ""), channel: String(r["channel"] ?? ""),
      category: typeof r["category"] === "string" ? r["category"] : null, condition: typeof r["item_condition"] === "string" ? r["item_condition"] : null,
    })) };
  });

/**
 * Platform-wide Trending uses only publicly readable bidding activity. Private
 * saves, offers and purchases must not influence a publicly readable ranking.
 */
/** Visitors receive the ranked order without activity identities or scores. */
export type PublicTrendingProduct = Omit<TrendingProduct, "score">;
export const toPublicTrending = (items: TrendingProduct[]): PublicTrendingProduct[] =>
  items.map(({ id, source, title, imageUrl, href, priceCents }) => ({ id, source, title, imageUrl, href, priceCents }));

export const getTrendingProducts = createServerFn({ method: "GET" }).handler(async (): Promise<{ ok: boolean; items: PublicTrendingProduct[] }> => {
  try {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { claimPublicAction } = await import("./publicActionLimits.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (!(await claimPublicAction(supabaseAdmin, "public-trending", getRequest().headers.get("cf-connecting-ip") || "unavailable", 120))) return { ok: false, items: [] };
    const { callerClient } = await import("./vaultPublic.server");
    // Always a visitor, including when staff are signed in: public ranking cannot
    // gain private inputs through the caller's administrative role.
    const { db } = callerClient(null);
    const nowMs = Date.now(), weights = parseTrendWeights(process.env["TRENDING_WEIGHTS"]);
    const since = new Date(nowMs - weights.windowHours * 3_600_000).toISOString(), nowIso = new Date(nowMs).toISOString();
    const { data: listings, error } = await db.from("listings")
      .select("id,title,image_url,price,buy_now_price,current_bid,seller_id,channel,visibility,closed_at,expires_at,is_demo,auction_status,vault_card_id")
      .eq("channel", "marketplace").eq("visibility", "public").eq("is_demo", false).is("closed_at", null).gt("expires_at", nowIso)
      .not("auction_status", "in", "(draft,private,cancelled)").order("created_at", { ascending: false }).limit(400);
    if (error) return { ok: false, items: [] };
    const ids = ((listings ?? []) as Array<{ id: string }>).map((l) => l.id);
    const signals = new Map<string, TrendSignal[]>();
    const add = (key: string, s: TrendSignal) => { const list = signals.get(key); if (list) list.push(s); else signals.set(key, [s]); };
    if (ids.length) {
      const bids = await db.from("listing_bids").select("listing_id,user_id,created_at").in("listing_id", ids).gte("created_at", since).order("created_at", { ascending: false }).limit(5000);
      if (bids.error) return { ok: false, items: [] };
      for (const r of (bids.data ?? []) as Array<{ listing_id: string; user_id: string; created_at: string }>) add(r.listing_id, { kind: "bid", actorId: r.user_id, at: r.created_at });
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
    if (shows === null) return { ok: false, items: [] };
    const showIds = ((shows ?? []) as Array<{ id: string }>).map((s) => s.id);
    if (showIds.length) {
      const { data: liveBids, error: liveBidsError } = await db.from("live_bids").select("stream_id,bidder_id,created_at").in("stream_id", showIds).gte("created_at", new Date(nowMs - 6 * 3_600_000).toISOString()).limit(5000);
      if (liveBidsError) return { ok: false, items: [] };
      const byShow = new Map<string, TrendSignal[]>();
      for (const b of (liveBids ?? []) as Array<{ stream_id: string; bidder_id: string; created_at: string }>) { const s: TrendSignal = { kind: "bid", actorId: b.bidder_id, at: b.created_at }; const list = byShow.get(b.stream_id); if (list) list.push(s); else byShow.set(b.stream_id, [s]); }
      for (const s of (shows ?? []) as Array<Record<string, unknown>>) candidates.push({
        id: `live:${String(s["id"])}`, source: "live", title: String(s["title"] ?? "Live show"), imageUrl: typeof s["thumbnail_url"] === "string" ? s["thumbnail_url"] : null,
        ownerId: typeof s["seller_id"] === "string" ? s["seller_id"] : null, href: { to: "/live/$id", params: { id: String(s["id"]) } }, priceCents: null,
        available: true, visibility: "public", signals: byShow.get(String(s["id"])) ?? [],
      });
    }
    // Bazaar has no public person-level engagement source yet. Do not rank it
    // from private checkout records or invent activity to fill the shelf.
    // Owner decision (Dec 15 2026): Trending counts every public bid and reads no private enforcement record,
    // so nothing about a member's suspension can be worked out from the public ranking.
    return { ok: true, items: toPublicTrending(rankTrending(candidates, weights, nowMs, 50)) };
  } catch (e) {
    console.error("trending failed", e);
    return { ok: false, items: [] };
  }
});
