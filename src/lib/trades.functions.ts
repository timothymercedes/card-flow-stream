// PullBid Live — Trade System server functions.
// Trades coordinate a physical card swap (plus optional cash) between two users.
// Ownership is validated server-side; reputation + XP are awarded on completion.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

export const OPEN_TRADE_STATUSES = ["pending", "accepted", "shipped", "delivered"] as const;

/** Caller RLS must authorize every selected card before a definer is invoked. */
async function assertTradeCardSelection(db: any, userId: string, toUser: string, fromCardIds: string[], toCardIds: string[]) {
  for (const [owner, ids] of [[userId, fromCardIds], [toUser, toCardIds]] as const) {
    if (!ids.length) continue;
    const result = await db.from("vault_cards").select("id,user_id").eq("user_id", owner).in("id", ids);
    if (result.error || result.data?.length !== ids.length || result.data.some((card: any) => card.user_id !== owner)) {
      throw new Error("Card unavailable for this trade");
    }
  }
}


// ---------- trade builder data (my offerable cards + their tradeable cards) ----------
export const getTradeBuilderData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ toUser: z.string().uuid(), excludeTradeId: z.string().uuid().optional() }).parse(input))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    if (data.toUser === userId) throw new Error("You cannot trade with yourself");
    if (data.excludeTradeId) {
      const { data: parent, error } = await context.supabase.from("trades").select("from_user,to_user,status").eq("id", data.excludeTradeId).single();
      if (error || !parent || parent.to_user !== userId || parent.from_user !== data.toUser || parent.status !== "pending") throw new Error("Cannot build a counter for this trade");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const cols = "id, name, image_url, market_price, estimated_value, accept_trades, trade_plus_cash, collection_only, status, visibility";
    const [{ data: mine }, { data: theirs }, { data: prof }] = await Promise.all([
      context.supabase.from("vault_cards").select(cols)
        .eq("user_id", userId).neq("status", "sold").eq("collection_only", false).limit(500),
      context.supabase.from("vault_cards").select(cols)
        .eq("user_id", data.toUser).neq("status", "sold").eq("collection_only", false)
        .or("accept_trades.eq.true,trade_plus_cash.eq.true").limit(500),
      supabaseAdmin.from("profiles").select("id, username, avatar_url").eq("id", data.toUser).single(),
    ]);

    // Only include the counterpart's cards the caller is allowed to see (honours Vault visibility).
    const theirVisible: any[] = [];
    for (const r of (theirs ?? []) as any[]) {
      const { data: ok } = await context.supabase.rpc("can_view_vault" as any, { _owner: data.toUser, _visibility: r.visibility ?? "private", _viewer: userId });
      if (ok === true) theirVisible.push(r);
    }
    const ids = [...(mine ?? []), ...theirVisible].map((r: any) => r.id);
    const { data: locks, error: lockError } = ids.length ? await supabaseAdmin.from("trade_card_locks").select("vault_card_id,trade_id").in("vault_card_id", ids) : { data: [], error: null };
    if (lockError) throw new Error("Could not verify card availability");
    const locked = new Set((locks ?? []).filter((l: any) => l.trade_id !== data.excludeTradeId).map((l: any) => l.vault_card_id));
    const map = (r: any) => ({
      id: r.id, name: r.name, image_url: r.image_url ?? null,
      value: Number(r.market_price ?? r.estimated_value ?? 0),
    });
    return {
      counterpart: { id: data.toUser, username: prof?.username ?? "user", avatar_url: prof?.avatar_url ?? null },
      myCards: (mine ?? []).filter((r: any) => !locked.has(r.id)).map(map),
      theirCards: theirVisible.filter((r: any) => !locked.has(r.id)).map(map),
    };
  });


const createSchema = z.object({
  toUser: z.string().uuid(),
  fromCardIds: z.array(z.string().uuid()).max(50),
  toCardIds: z.array(z.string().uuid()).max(50),
  cashAmount: z.number().min(0).max(1_000_000).default(0),
  cashDirection: z.enum(["none", "from_pays", "to_pays"]).default("none"),
  message: z.string().max(1000).optional(),
});

export const createTrade = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => createSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    if (data.toUser === userId) throw new Error("You cannot trade with yourself");
    if (data.fromCardIds.length + data.toCardIds.length === 0 && data.cashAmount === 0)
      throw new Error("A trade must include at least one card or cash");
    await assertTradeCardSelection(context.supabase, userId, data.toUser, data.fromCardIds, data.toCardIds);

    const { data: id, error } = await context.supabase.rpc("trade_create", {
      p_to: data.toUser, p_from_cards: data.fromCardIds, p_to_cards: data.toCardIds,
      p_cash: data.cashAmount, p_direction: data.cashDirection, p_message: data.message,
    });
    if (error) throw new Error(error.message);
    return { id };

  });

// ---------- list ----------
export const listMyTrades = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: trades, error } = await context.supabase
      .from("trades")
      .select("*")
      .or(`from_user.eq.${userId},to_user.eq.${userId}`)
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);

    const tradeIds = (trades ?? []).map((t: any) => t.id);
    const userIds = Array.from(new Set((trades ?? []).flatMap((t: any) => [t.from_user, t.to_user])));

    const [{ data: items }, { data: profiles }, { data: myRatings }] = await Promise.all([
      tradeIds.length
        ? context.supabase.from("trade_items").select("*").in("trade_id", tradeIds)
        : Promise.resolve({ data: [] as any[] }),
      userIds.length
        ? supabaseAdmin.from("profiles").select("id, username, avatar_url").in("id", userIds)
        : Promise.resolve({ data: [] as any[] }),
      tradeIds.length
        ? supabaseAdmin.from("trade_ratings").select("trade_id").eq("rater_id", userId).in("trade_id", tradeIds)
        : Promise.resolve({ data: [] as any[] }),
    ]);

    const { data: issues, error: issueError } = tradeIds.length ? await context.supabase.from("trade_issues").select("*").in("trade_id", tradeIds) : { data: [], error: null };
    if (issueError) throw new Error(issueError.message);
    const flags = await Promise.all(tradeIds.map(async (id: string) => {
      const { data: blocked, error } = await context.supabase.rpc("trade_has_issue", { p_trade: id });
      if (error) throw new Error(error.message);
      return [id, blocked] as const;
    }));
    const issueFlags = new Map(flags);
    const pmap = new Map((profiles ?? []).map((p: any) => [p.id, p]));
    const ratedSet = new Set((myRatings ?? []).map((r: any) => r.trade_id));

    return (trades ?? []).map((t: any) => {
      const counterpartId = t.from_user === userId ? t.to_user : t.from_user;
      const cp = pmap.get(counterpartId);
      return {
        ...t,
        role: t.from_user === userId ? "outgoing" : "incoming",
        counterpart: { id: counterpartId, username: cp?.username ?? "user", avatar_url: cp?.avatar_url ?? null },
        items: (items ?? []).filter((i: any) => i.trade_id === t.id),
        i_rated: ratedSet.has(t.id),
        has_unresolved_issue: issueFlags.get(t.id) === true,
        my_issues: (issues ?? []).filter((i) => i.trade_id === t.id),
      };
    });
  });

// ---------- respond (accept / cancel / counter) ----------
const respondSchema = z.object({
  tradeId: z.string().uuid(),
  action: z.enum(["accept", "cancel", "counter"]),
  // counter payload
  fromCardIds: z.array(z.string().uuid()).max(50).optional(),
  toCardIds: z.array(z.string().uuid()).max(50).optional(),
  cashAmount: z.number().min(0).max(1_000_000).optional(),
  cashDirection: z.enum(["none", "from_pays", "to_pays"]).optional(),
  message: z.string().max(1000).optional(),
});

export const respondToTrade = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => respondSchema.parse(input))
  .handler(async ({ data, context }) => {
    if (data.action === "counter") {
      const { data: trade, error: readError } = await context.supabase.from("trades").select("from_user,to_user,status").eq("id", data.tradeId).single();
      if (readError || !trade || trade.to_user !== context.userId || trade.status !== "pending") throw new Error("Trade not found");
      await assertTradeCardSelection(context.supabase, context.userId, trade.from_user, data.fromCardIds ?? [], data.toCardIds ?? []);
      const { data: newTradeId, error } = await context.supabase.rpc("trade_create", {
        p_to: trade.from_user, p_from_cards: data.fromCardIds ?? [], p_to_cards: data.toCardIds ?? [],
        p_cash: data.cashAmount ?? 0, p_direction: data.cashDirection ?? "none", p_message: data.message, p_parent: data.tradeId,
      });
      if (error) throw new Error(error.message);
      return { status: "countered", newTradeId };
    }
    const { data: status, error } = await context.supabase.rpc("trade_action", { p_trade: data.tradeId, p_action: data.action });
    if (error) throw new Error(error.message);
    return { status };
  });

// Legacy callers fail closed rather than bypassing independent receipt consent.
export const advanceTrade = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ tradeId: z.string().uuid() }).parse(input))
  .handler(async () => { throw new Error("Use your shipment and receipt controls instead"); });

export const updateTradeProgress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    tradeId: z.string().uuid(), action: z.enum(["ship", "receive", "issue", "resolve_issue"]),
    carrier: z.string().trim().min(2).max(80).optional(), tracking: z.string().trim().min(3).max(120).optional(),
    body: z.string().trim().min(10).max(2000).optional(), issueId: z.string().uuid().optional(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: status, error } = await context.supabase.rpc("trade_action", {
      p_trade: data.tradeId, p_action: data.action, p_carrier: data.carrier,
      p_tracking: data.tracking, p_body: data.body, p_issue: data.issueId,
    });
    if (error) throw new Error(error.message);
    return { status };
  });

// ---------- rate ----------
export const rateTrade = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({
      tradeId: z.string().uuid(),
      stars: z.number().int().min(1).max(5),
      comment: z.string().max(1000).optional(),
    }).parse(input))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: trade, error } = await context.supabase
      .from("trades").select("id,from_user,to_user,status").eq("id", data.tradeId).single();
    if (error || !trade) throw new Error("Trade not found");
    if (trade.from_user !== userId && trade.to_user !== userId) throw new Error("Not allowed");
    if (trade.status !== "completed") throw new Error("You can only rate completed trades");

    const ratee = trade.from_user === userId ? trade.to_user : trade.from_user;
    const { error: rErr } = await supabaseAdmin.from("trade_ratings").insert({
      trade_id: trade.id, rater_id: userId, ratee_id: ratee,
      stars: data.stars, comment: data.comment ?? null,
    });
    if (rErr) {
      if (rErr.code === "23505") throw new Error("You already rated this trade");
      throw new Error(rErr.message);
    }
    return { ok: true };
  });

// ---------- reputation ----------
export const getTraderReputation = createServerFn({ method: "GET" })
  .inputValidator((input) => z.object({ userId: z.guid() }).parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: ratings }, { count: completed }] = await Promise.all([
      supabaseAdmin.from("trade_ratings").select("stars").eq("ratee_id", data.userId),
      supabaseAdmin.from("trades").select("id", { count: "exact", head: true })
        .eq("status", "completed").or(`from_user.eq.${data.userId},to_user.eq.${data.userId}`),
    ]);
    const list = ratings ?? [];
    const avg = list.length ? list.reduce((s: number, r: any) => s + r.stars, 0) / list.length : 0;
    const completedTrades = completed ?? 0;
    let badge: "none" | "trusted" | "elite" = "none";
    if (completedTrades >= 50 && avg >= 4.8) badge = "elite";
    else if (completedTrades >= 10 && avg >= 4.5) badge = "trusted";
    return {
      averageStars: Math.round(avg * 10) / 10,
      ratingCount: list.length,
      completedTrades,
      badge,
    };
  });

// ============================================================================
// Smart Trade Discovery — matches the cards you WANT (wishlist + cards missing
// from sets you're close to completing) against tradeable cards other
// collectors own. Reverse-matches their wishlists against your tradeable cards
// to surface mutual ("both win") trade opportunities, ranked highest.
// Owner-centric: "Collector X has 3 cards you need and wants 2 of yours."
// ============================================================================
const dNorm = (v: unknown) => String(v ?? "").trim();
const dNumN = (v: unknown) => dNorm(v).replace(/^0+(?=\d)/, "").toLowerCase();
const dSetN = (v: unknown) => dNorm(v).toLowerCase();
const TRADEABLE_OR = "accept_trades.eq.true,trade_plus_cash.eq.true";

function pushTo<T>(map: Map<string, T[]>, key: string, val: T) {
  const arr = map.get(key);
  if (arr) arr.push(val);
  else map.set(key, [val]);
}

export const getTradeDiscovery = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context;
    // RLS is authoritative for both private wishlists and owner/per-card Vault privacy.
    const db = context.supabase;
    const { computeCollectionBooks } = await import("@/lib/collection.functions");

    const tcols =
      "id, user_id, name, image_url, market_price, estimated_value, card_identity_id, tcg_set, tcg_number";

    // 1) What the user WANTS — from their wishlist.
    const { data: wl, error: wishlistError } = await db
      .from("wishlist_items")
      .select("card_identity_id, set_name, tcg_number, name")
      .eq("user_id", userId)
      .limit(300);
    if (wishlistError) throw new Error("Trade discovery is unavailable.");
    const wantIdentity = new Set<string>();
    const wantSetNum = new Set<string>();
    const wantSets = new Set<string>();
    (wl ?? []).forEach((w: any) => {
      if (w.card_identity_id) wantIdentity.add(w.card_identity_id);
      if (w.set_name && w.tcg_number) wantSetNum.add(`${dSetN(w.set_name)}|${dNumN(w.tcg_number)}`);
      if (w.set_name) wantSets.add(w.set_name);
    });

    // 2) Sets the user is close to completing — any card they don't own counts.
    const books = await computeCollectionBooks(db, userId);
    const nearSets = books
      .filter((b) => b.kind === "set" && !b.complete && (b.completion ?? 0) >= 40)
      .sort((a, b) => (b.completion ?? 0) - (a.completion ?? 0))
      .slice(0, 6);
    const ownedBySet = new Map<string, Set<string>>();
    for (const b of nearSets) {
      const { data: mine, error } = await db
        .from("vault_cards")
        .select("tcg_number")
        .eq("user_id", userId)
        .eq("is_sold", false)
        .eq("tcg_set", b.setName)
        .limit(3000);
      if (error) throw new Error("Trade discovery is unavailable.");
      ownedBySet.set(
        dSetN(b.setName),
        new Set((mine ?? []).map((m: any) => dNumN(m.tcg_number)).filter(Boolean)),
      );
    }

    // 3) Find tradeable cards from OTHER collectors that match what we want.
    const matchesByOwner = new Map<string, any[]>();
    const seen = new Map<string, Set<string>>();
    const addCard = (ownerId: string, c: any, reason: string) => {
      if (!ownerId || ownerId === userId) return;
      if (!seen.has(ownerId)) seen.set(ownerId, new Set());
      const ownerSeen = seen.get(ownerId);
      if (!ownerSeen || ownerSeen.has(c.id)) return;
      ownerSeen.add(c.id);
      pushTo(matchesByOwner, ownerId, {
        vaultCardId: c.id,
        name: c.name,
        image: c.image_url ?? null,
        value: Number(c.market_price ?? c.estimated_value ?? 0),
        reason,
      });
    };

    // 3a) Exact wishlist matches by card identity.
    const idArr = [...wantIdentity];
    for (let i = 0; i < idArr.length; i += 100) {
      const { data, error } = await db
        .from("vault_cards")
        .select(tcols)
        .in("card_identity_id", idArr.slice(i, i + 100))
        .eq("is_sold", false)
        .eq("is_demo", false)
        .eq("collection_only", false)
        .neq("user_id", userId)
        .or(TRADEABLE_OR)
        .limit(2000);
      if (error) throw new Error("Trade discovery is unavailable.");
      (data ?? []).forEach((c: any) => addCard(c.user_id, c, "On your wishlist"));
    }

    // 3b) Set-based matches (wishlist set+number, and near-complete missing).
    const setNames = [...new Set([...wantSets, ...nearSets.map((b) => b.setName)])];
    for (let i = 0; i < setNames.length; i += 50) {
      const { data, error } = await db
        .from("vault_cards")
        .select(tcols)
        .in("tcg_set", setNames.slice(i, i + 50))
        .eq("is_sold", false)
        .eq("is_demo", false)
        .eq("collection_only", false)
        .neq("user_id", userId)
        .or(TRADEABLE_OR)
        .limit(3000);
      if (error) throw new Error("Trade discovery is unavailable.");
      (data ?? []).forEach((c: any) => {
        const setL = dSetN(c.tcg_set);
        const numL = dNumN(c.tcg_number);
        if (numL && wantSetNum.has(`${setL}|${numL}`)) {
          addCard(c.user_id, c, "On your wishlist");
          return;
        }
        const owned = ownedBySet.get(setL);
        if (owned && numL && !owned.has(numL)) {
          const setName = nearSets.find((b) => dSetN(b.setName) === setL)?.setName ?? c.tcg_set;
          addCard(c.user_id, c, `Completes ${setName}`);
        }
      });
    }

    if (matchesByOwner.size === 0) return { opportunities: [] };
    const ownerIds = [...matchesByOwner.keys()];

    // 4) Reverse match — what I can OFFER these owners (their wishlist vs my cards).
    const { data: myCards, error: myCardsError } = await db
      .from("vault_cards")
      .select(tcols)
      .eq("user_id", userId)
      .eq("is_sold", false)
      .eq("is_demo", false)
      .eq("collection_only", false)
      .or(TRADEABLE_OR)
      .limit(500);
    if (myCardsError) throw new Error("Trade discovery is unavailable.");
    const myByIdentity = new Map<string, any[]>();
    const myBySetNum = new Map<string, any[]>();
    (myCards ?? []).forEach((c: any) => {
      if (c.card_identity_id) pushTo(myByIdentity, c.card_identity_id, c);
      if (c.tcg_set && c.tcg_number) pushTo(myBySetNum, `${dSetN(c.tcg_set)}|${dNumN(c.tcg_number)}`, c);
    });
    const offerByOwner = new Map<string, any[]>();
    const offerSeen = new Map<string, Set<string>>();
    for (let i = 0; i < ownerIds.length; i += 100) {
      const { data: theirWl, error } = await db
        .from("wishlist_items")
        .select("user_id, card_identity_id, set_name, tcg_number")
        .in("user_id", ownerIds.slice(i, i + 100))
        .limit(3000);
      if (error) throw new Error("Trade discovery is unavailable.");
      (theirWl ?? []).forEach((w: any) => {
        let cand: any[] = [];
        if (w.card_identity_id && myByIdentity.has(w.card_identity_id)) {
          cand = myByIdentity.get(w.card_identity_id) ?? [];
        } else if (w.set_name && w.tcg_number) {
          cand = myBySetNum.get(`${dSetN(w.set_name)}|${dNumN(w.tcg_number)}`) ?? [];
        }
        if (!cand.length) return;
        if (!offerSeen.has(w.user_id)) offerSeen.set(w.user_id, new Set());
        cand.forEach((c) => {
          const offered = offerSeen.get(w.user_id);
          if (!offered || offered.has(c.id)) return;
          offered.add(c.id);
          pushTo(offerByOwner, w.user_id, {
            vaultCardId: c.id,
            name: c.name,
            image: c.image_url ?? null,
            value: Number(c.market_price ?? c.estimated_value ?? 0),
          });
        });
      });
    }

    // 5) Profiles + assemble + rank (mutual first, then by how many they have).
    const { data: profs, error: profilesError } = await db
      .from("profiles")
      .select("id, username, avatar_url")
      .in("id", ownerIds);
    if (profilesError) throw new Error("Trade discovery is unavailable.");
    const profMap = new Map((profs ?? []).map((p: any) => [p.id, p]));

    const opportunities = ownerIds
      .map((id) => {
        const want = matchesByOwner.get(id) ?? [];
        const offer = offerByOwner.get(id) ?? [];
        const p = profMap.get(id);
        return {
          ownerId: id,
          username: p?.username ?? "collector",
          avatarUrl: p?.avatar_url ?? null,
          theyHave: want.slice(0, 12),
          theyHaveCount: want.length,
          iCanOffer: offer.slice(0, 12),
          iCanOfferCount: offer.length,
          mutual: offer.length > 0,
        };
      })
      .sort((a, b) => {
        if (a.mutual !== b.mutual) return a.mutual ? -1 : 1;
        return b.theyHaveCount - a.theyHaveCount;
      })
      .slice(0, 30);

    return { opportunities };
  });
