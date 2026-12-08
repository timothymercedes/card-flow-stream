import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MAX_BULK_ITEMS, bulkSummary, planBulkOfferChange, type BulkCard } from "./vaultBulkOffers";

/**
 * The owner switches "Accepting offers" on or off for many of their own Vault items.
 * Runs as the signed-in owner, so the database's own rules still decide what they may change.
 * Switching off also stops offers on the item's own listing and closes offers that were still waiting,
 * telling those buyers once. Accepted offers and paid orders are never touched here.
 */
export const bulkSetVaultOffers = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ cardIds: z.array(z.string().uuid()).min(1).max(MAX_BULK_ITEMS), accept: z.boolean() }).parse(i))
  .handler(async ({ data, context }) => {
    const db = context.supabase, me = context.userId;
    const ids = [...new Set(data.cardIds)];
    const [{ data: cards, error }, { data: locks, error: lockError }] = await Promise.all([
      db.from("vault_cards").select("id,accept_offers,accept_trades,trade_plus_cash,collection_only,is_sold,listed_listing_id,name").eq("user_id", me).in("id", ids),
      db.from("trade_card_locks").select("vault_card_id").in("vault_card_id", ids),
    ]);
    if (error || lockError) return { ok: false as const, message: "Your items could not be read. Nothing was changed." };
    const rows = (cards ?? []) as Array<BulkCard & { listed_listing_id: string | null; name: string }>;
    const plan = planBulkOfferChange(rows, new Set(ids), data.accept, new Set(((locks ?? []) as Array<{ vault_card_id: string }>).map((l) => l.vault_card_id)));
    let changed = 0;
    for (const collectionOnly of [true, false]) {
      const group = plan.patches.filter((p) => p.collection_only === collectionOnly).map((p) => p.id);
      if (!group.length) continue;
      const { data: done, error: e } = await db.from("vault_cards").update({ accept_offers: data.accept, collection_only: collectionOnly }).eq("user_id", me).in("id", group).select("id");
      if (e) return { ok: false as const, message: changed ? `Only ${changed} item${changed === 1 ? " was" : "s were"} changed before a problem stopped the rest. Please refresh and try again.` : "The change could not be saved. Nothing was changed." };
      changed += done?.length ?? 0;
    }
    let closedOffers = 0;
    if (!data.accept) {
      const listingIds = rows.filter((r) => plan.patches.some((p) => p.id === r.id) && r.listed_listing_id).map((r) => r.listed_listing_id as string);
      if (listingIds.length) {
        // New offers stop at once; the listing's other selling methods are kept as they are.
        await db.from("listings").update({ accepts_offers: false }).eq("seller_id", me).in("id", listingIds).is("closed_at", null);
        const { data: closed } = await db.from("offers").update({ status: "rejected" }).eq("seller_id", me).eq("status", "pending").in("listing_id", listingIds).select("id");
        closedOffers = closed?.length ?? 0;
        if (closedOffers) {
          const { sendActivityAlert } = await import("./activityNotify.server");
          for (const o of (closed ?? []) as Array<{ id: string }>) await sendActivityAlert(me, { event: "offer_response", offerId: o.id }).catch(() => null);
        }
      }
    }
    return { ok: true as const, changed, closedOffers, message: bulkSummary(plan, data.accept) + (closedOffers ? ` ${closedOffers} waiting offer${closedOffers === 1 ? " was" : "s were"} closed and the buyer${closedOffers === 1 ? " was" : "s were"} told.` : "") };
  });
