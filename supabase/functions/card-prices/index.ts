// Fetch + cache Pokémon card prices from the free Pokémon TCG API.
// GET ?id=<pokemon_cards.id>  → returns cached row, refreshing if stale > 24h.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { verifyUser } from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const STALE_MS = 24 * 60 * 60 * 1000;

function pickTrend(prices: any): string {
  // crude heuristic on tcgplayer holofoil/normal trend
  const market = prices?.holofoil?.market ?? prices?.normal?.market ?? prices?.reverseHolofoil?.market ?? null;
  const low = prices?.holofoil?.low ?? prices?.normal?.low ?? null;
  if (!market) return "Stable Demand 📊";
  if (low && market > low * 1.25) return "Trending Up 📈";
  if (market > 50) return "Hot Right Now 🔥";
  if (market > 100) return "Rare Find 💎";
  return "Stable Demand 📊";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    if (!id || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) return new Response(JSON.stringify({ error: "missing id" }), { status: 400, headers: { ...corsHeaders, "content-type": "application/json" } });

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: existing } = await supabase.from("pokemon_cards").select("*").eq("id", id).maybeSingle();
    const fresh = existing?.prices_updated_at && (Date.now() - new Date(existing.prices_updated_at).getTime()) < STALE_MS;
    if (existing && fresh) {
      return new Response(JSON.stringify({ card: existing, cached: true }), { headers: { ...corsHeaders, "content-type": "application/json" } });
    }

    // Public cached card data stays available. Only an authenticated, active
    // member may spend provider quota refreshing a bounded public card ID.
    const auth = await verifyUser(req);
    if (!auth.ok) return new Response(JSON.stringify({ error: "Sign in to refresh card prices" }), { status: 401, headers: { ...corsHeaders, "content-type": "application/json" } });
    const caller = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!, { global: { headers: { Authorization: `Bearer ${auth.token}` } }, auth: { persistSession: false } });
    const active = await caller.rpc("security_actor_active");
    if (active.error || active.data !== true) return new Response(JSON.stringify({ error: "Access unavailable" }), { status: 403, headers: corsHeaders });
    // The shared card catalog is written by staff only: a member's request never changes it.
    const [isAdmin, isOwner] = await Promise.all([
      caller.rpc("has_role", { _user_id: auth.userId, _role: "admin" }),
      caller.rpc("has_role", { _user_id: auth.userId, _role: "owner" }),
    ]);
    if (isAdmin.data !== true && isOwner.data !== true) {
      if (existing) return new Response(JSON.stringify({ card: existing, cached: true, stale: true }), { headers: { ...corsHeaders, "content-type": "application/json" } });
      return new Response(JSON.stringify({ error: "Card not available yet" }), { status: 403, headers: { ...corsHeaders, "content-type": "application/json" } });
    }
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`card-price-refresh:${auth.userId}`));
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,"0")).join("");
    const quota = await supabase.rpc("claim_security_request", { _key_hash: hash, _max: 30, _seconds: 3600 });
    if (quota.error || quota.data !== true) return new Response(JSON.stringify({ error: "Please wait before refreshing more card prices" }), { status: 429, headers: corsHeaders });
    // Fetch from Pokémon TCG API
    const apiKey = Deno.env.get("POKEMONTCG_API_KEY");
    const res = await fetch(`https://api.pokemontcg.io/v2/cards/${encodeURIComponent(id)}`, {
      headers: apiKey ? { "X-Api-Key": apiKey } : {},
    });
    if (!res.ok) {
      if (existing) return new Response(JSON.stringify({ card: existing, cached: true, stale: true }), { headers: { ...corsHeaders, "content-type": "application/json" } });
      return new Response(JSON.stringify({ error: "card not found" }), { status: 404, headers: { ...corsHeaders, "content-type": "application/json" } });
    }
    const { data: card } = await res.json();
    if (card?.id !== id) return new Response(JSON.stringify({ error: "Card identity mismatch" }), { status: 502, headers: corsHeaders });
    const prices = card?.tcgplayer?.prices ?? {};
    const tcgMarket = prices?.holofoil?.market ?? prices?.normal?.market ?? prices?.reverseHolofoil?.market ?? prices?.["1stEditionHolofoil"]?.market ?? null;
    const row = {
      id: card.id as string,
      name: card.name,
      set_name: card.set?.name ?? null,
      set_code: card.set?.id ?? null,
      number: card.number ?? null,
      rarity: card.rarity ?? null,
      year: card.set?.releaseDate ? String(card.set.releaseDate).slice(0, 4) : null,
      is_holo: !!prices?.holofoil,
      is_reverse_holo: !!prices?.reverseHolofoil,
      subtypes: card.subtypes ?? null,
      image_small: card.images?.small ?? null,
      image_large: card.images?.large ?? null,
      tcgplayer_price: tcgMarket,
      last_sold_price: tcgMarket,
      trend: pickTrend(prices),
      prices_updated_at: new Date().toISOString(),
      raw: card,
    };
    await supabase.from("pokemon_cards").upsert(row, { onConflict: "id" });
    return new Response(JSON.stringify({ card: row, cached: false }), { headers: { ...corsHeaders, "content-type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: "Card prices unavailable" }), { status: 500, headers: { ...corsHeaders, "content-type": "application/json" } });
  }
});
