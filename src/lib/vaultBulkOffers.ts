/**
 * Changing "Accepting offers" for many Vault items at once (pure, client-safe).
 * Switching offers off never deletes an item, removes its hearts or changes who can see it.
 * It stops new offers at once and closes offers that were still waiting; accepted offers,
 * held items, running auctions and paid orders are left to their own rules.
 */
export type BulkCard = { id: string; accept_offers?: boolean | null; accept_trades?: boolean | null; trade_plus_cash?: boolean | null; collection_only?: boolean | null; is_sold?: boolean | null };
export type OfferFilter = "all" | "accepting" | "not_accepting";
export const MAX_BULK_ITEMS = 500;

export const matchesOfferFilter = (c: BulkCard, f: OfferFilter) => f === "all" || (f === "accepting") === (c.accept_offers === true);

export type BulkPatch = { id: string; accept_offers: boolean; collection_only: boolean };
export type BulkPlan = { patches: BulkPatch[]; unchanged: string[]; skippedLocked: string[]; skippedSold: string[] };

/** Works out exactly which items change. Items locked in a trade or already sold are left alone and reported. */
export function planBulkOfferChange(cards: BulkCard[], selected: ReadonlySet<string>, accept: boolean, lockedIds: ReadonlySet<string>): BulkPlan {
  const plan: BulkPlan = { patches: [], unchanged: [], skippedLocked: [], skippedSold: [] };
  for (const c of cards) {
    if (!selected.has(c.id)) continue;
    if (c.is_sold) { plan.skippedSold.push(c.id); continue; }
    if (lockedIds.has(c.id)) { plan.skippedLocked.push(c.id); continue; }
    if ((c.accept_offers === true) === accept) { plan.unchanged.push(c.id); continue; }
    // Same rule as the single-item switch: "collection only" is on exactly when nothing else is offered.
    const stillOffered = accept || c.accept_trades === true || c.trade_plus_cash === true;
    plan.patches.push({ id: c.id, accept_offers: accept, collection_only: !stillOffered });
  }
  return plan;
}

export function bulkSummary(plan: BulkPlan, accept: boolean): string {
  const n = plan.patches.length;
  const parts = [n === 0 ? "No items needed changing" : `${n} item${n === 1 ? "" : "s"} marked ${accept ? "Accepting Offers" : "Not Accepting Offers"}`];
  if (plan.skippedLocked.length) parts.push(`${plan.skippedLocked.length} locked in a trade and left as is`);
  if (plan.skippedSold.length) parts.push(`${plan.skippedSold.length} already sold and left as is`);
  return parts.join("; ") + ".";
}
