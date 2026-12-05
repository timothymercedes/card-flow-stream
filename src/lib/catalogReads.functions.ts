import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Card catalog/price reads for signed-in members. The underlying catalog tables
// are staff-only in the database, so members read them only through these
// bounded, column-limited server lookups.

const likeSafe = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`).slice(0, 120);

export const searchTcgCatalog = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        game: z.string().max(60).optional(),
        name: z.string().max(120).optional(),
        cleanName: z.string().max(120).optional(),
        set: z.string().max(120).optional(),
        number: z.string().max(40).optional(),
        rarity: z.string().max(60).optional(),
        limit: z.number().int().min(1).max(30).default(12),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (!data.name && !data.cleanName) return [];
    let q = supabaseAdmin
      .from("tcg_prices")
      .select("tcgplayer_product_id, name, set_name, number, rarity, image_url, market_price, low_price, mid_price")
      .limit(data.limit);
    if (data.game) q = q.eq("game", data.game);
    if (data.cleanName) q = q.ilike("clean_name", `%${likeSafe(data.cleanName)}%`);
    if (data.name) q = q.ilike("name", `%${likeSafe(data.name)}%`).order("market_price", { ascending: false, nullsFirst: false });
    if (data.set) q = q.ilike("set_name", `%${likeSafe(data.set)}%`);
    if (data.number) q = q.ilike("number", `%${likeSafe(data.number)}%`);
    if (data.rarity) q = q.ilike("rarity", `%${likeSafe(data.rarity)}%`);
    const { data: rows, error } = await q;
    if (error) {
      console.error("[catalog] tcg search failed", error.message);
      return [];
    }
    return rows ?? [];
  });

const historyKey = (name: string, set?: string | null, number?: string | null) =>
  `${(name || "").toLowerCase()}|${(set || "").toLowerCase()}|${(number || "").toLowerCase()}`;

// Price history is staff-only in the database. A member gets it only for a
// Vault card they are allowed to see: the card is read with the member's own
// access, and the lookup keys come from that card, never from the request.
export const getCardPriceHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ vaultCardId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    type P = { captured_at: string; market_price: number | null };
    const empty = { direct: [] as P[], fallback: [] as P[] };
    const { data: card } = await context.supabase
      .from("vault_cards")
      .select("id, name, tcg_set, tcg_number, card_identity_id")
      .eq("id", data.vaultCardId)
      .maybeSingle();
    if (!card) return empty;
    const c = card as { name: string | null; tcg_set: string | null; tcg_number: string | null; card_identity_id: string | null };
    const name = (c.name ?? "").slice(0, 200);
    const keys = [...new Set([historyKey(name, c.tcg_set, c.tcg_number), c.card_identity_id].filter(Boolean) as string[])].map((k) => k.slice(0, 300));

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const since = new Date(Date.now() - 1000 * 60 * 60 * 24 * 3650).toISOString();
    let direct: P[] = [];
    if (keys.length) {
      const { data: rows } = await supabaseAdmin
        .from("card_price_history")
        .select("captured_at, market_price")
        .in("card_key", keys)
        .gte("captured_at", since)
        .order("captured_at", { ascending: true })
        .limit(2500);
      direct = (rows ?? []) as P[];
    }
    let fallback: P[] = [];
    if (direct.filter((p) => p.market_price != null).length < 2 && name) {
      let q = supabaseAdmin
        .from("card_price_history")
        .select("captured_at, market_price")
        .ilike("name", likeSafe(name))
        .gte("captured_at", since)
        .order("captured_at", { ascending: true })
        .limit(2500);
      if (c.tcg_set) q = q.ilike("tcg_set", `%${likeSafe(c.tcg_set)}%`);
      if (c.tcg_number) q = q.eq("tcg_number", c.tcg_number);
      const { data: rows } = await q;
      fallback = (rows ?? []) as P[];
    }
    return { direct, fallback };
  });
