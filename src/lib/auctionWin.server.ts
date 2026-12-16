// Server-only: completes a timed Marketplace auction for its highest bidder. The listing is closed "at auction" for
// the winner and one unpaid order is created at the winning bid; payment then runs through the normal Marketplace
// checkout, exactly like an accepted offer. Safe to repeat: the close is a conditional update and the order's id is the
// winning bid's id, so the scheduled job and the winner pressing Pay at the same moment cannot create two orders.
import { auctionWin } from "./auctionWin";
import { offerOrderAmounts } from "./acceptedOfferOrder";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
const COLUMNS = "id,seller_id,channel,is_auction,is_demo,auction_status,auction_ends_at,current_bid,reserve_price,top_bidder_id,shipping_price,closed_at,closed_by,closed_winner_id,title,image_url";
export type AuctionWinResult = { error: string; needsAddress?: boolean } | { orderId: string; alreadyPaid: boolean; winnerId: string };

export async function completeEndedAuction(admin: Db, listingId: string, callerId?: string): Promise<AuctionWinResult> {
  const { data: listing } = await admin.from("listings").select(COLUMNS).eq("id", listingId).maybeSingle();
  const win = auctionWin(listing, Date.now());
  if (!win.ok) return { error: win.reason };
  if (callerId && callerId !== win.winnerId) return { error: "Only the winning bidder can pay for this auction" };

  if (!win.alreadyClosed) {
    const { data: closedNow, error } = await admin.from("listings")
      .update({ closed_at: new Date().toISOString(), closed_by: "auction", closed_winner_id: win.winnerId, auction_status: "sold" })
      .eq("id", listingId).is("closed_at", null).eq("top_bidder_id", win.winnerId).select("id");
    if (error) return { error: "This auction could not be completed. Try again shortly." };
    if (((closedNow ?? []) as unknown[]).length > 0) {
      // Told once, by whichever request completed the auction.
      const price = `$${win.amount.toFixed(2)}`;
      const { error: noteError } = await admin.from("notifications").insert([
        { user_id: win.winnerId, type: "won", body: `🏆 You won "${listing.title}" at ${price}. Pay now to complete your purchase.`, link: `/market/${listingId}` },
        { user_id: listing.seller_id, type: "sale", body: `Your auction "${listing.title}" ended with a winning bid of ${price}. You'll be told when the buyer pays.`, link: `/market/${listingId}` },
      ]);
      if (noteError) console.error("auction win notice failed", listingId, noteError.message);
    } else {
      const { data: again } = await admin.from("listings").select(COLUMNS).eq("id", listingId).maybeSingle();
      const recheck = auctionWin(again, Date.now());
      if (!recheck.ok || !recheck.alreadyClosed || recheck.winnerId !== win.winnerId) return { error: "This auction was completed another way" };
    }
  }

  const { data: existing } = await admin.from("orders").select("id,payment_status").eq("listing_id", listingId).eq("buyer_id", win.winnerId)
    .in("payment_status", ["awaiting_payment", "paid"]).limit(1).maybeSingle();
  if (existing) return { orderId: existing.id as string, alreadyPaid: existing.payment_status === "paid", winnerId: win.winnerId };
  const { count } = await admin.from("orders").select("id", { count: "exact", head: true }).eq("listing_id", listingId).eq("buyer_id", win.winnerId);
  if ((count ?? 0) > 0) return { error: "This auction's order is no longer open" };

  const { data: bid } = await admin.from("listing_bids").select("id").eq("listing_id", listingId).eq("user_id", win.winnerId)
    .order("amount", { ascending: false }).limit(1).maybeSingle();
  if (!bid) return { error: "The winning bid could not be found" };
  const { data: p } = await admin.from("profiles")
    .select("full_name,username,address_line1,address_city,address_state,address_zip,address_country").eq("id", win.winnerId).maybeSingle();
  if (!p?.address_line1 || !p?.address_city || !p?.address_zip) return { error: "Add your shipping address in Settings before paying", needsAddress: true };
  const { error: insertError } = await admin.from("orders").insert({
    id: bid.id, listing_id: listingId, buyer_id: win.winnerId, seller_id: listing.seller_id,
    title: listing.title, item_image_url: listing.image_url,
    ...offerOrderAmounts(win.amount, win.shipping), quantity: 1,
    status: "pending", payment_status: "awaiting_payment", idempotency_key: `auction:${listingId}`,
    ship_name: p.full_name || p.username || "", ship_address: p.address_line1, ship_city: p.address_city,
    ship_state: p.address_state || "", ship_zip: p.address_zip, ship_country: p.address_country || "US",
  });
  if (insertError) {
    const { data: same } = await admin.from("orders").select("id,payment_status,buyer_id").eq("id", bid.id).maybeSingle();
    if (same?.buyer_id === win.winnerId && (same.payment_status === "awaiting_payment" || same.payment_status === "paid")) {
      return { orderId: same.id as string, alreadyPaid: same.payment_status === "paid", winnerId: win.winnerId };
    }
    return { error: same ? "This auction's order is no longer open" : insertError.message };
  }
  try {
    const { applyCombinedShipping } = await import("./shippingEnforce.server");
    const { data: group } = await admin.from("orders")
      .select("id,amount,shipping_amount,quantity,listing_id,stream_id,created_at,ship_country,title,seller_id")
      .eq("buyer_id", win.winnerId).eq("seller_id", listing.seller_id).eq("payment_status", "awaiting_payment").limit(200);
    await applyCombinedShipping(admin, group ?? []);
  } catch (e) { console.error("auction order shipping sync failed", e); }
  return { orderId: bid.id as string, alreadyPaid: false, winnerId: win.winnerId };
}

/** Scheduled sweep: auctions whose timer ran out with a winning bid are completed for their winners. */
export async function completeEndedAuctions(admin: Db, limit = 200): Promise<{ completed: number; waiting: number }> {
  const { data } = await admin.from("listings").select("id")
    .eq("channel", "marketplace").eq("is_auction", true).eq("is_demo", false).is("closed_at", null)
    .not("top_bidder_id", "is", null).in("auction_status", ["active", "accepted_below_reserve"])
    .lte("auction_ends_at", new Date().toISOString()).order("auction_ends_at", { ascending: true }).limit(limit);
  let completed = 0, waiting = 0;
  for (const l of (data ?? []) as { id: string }[]) {
    const r = await completeEndedAuction(admin, l.id);
    // A winner without an address still has the auction closed for them; the order is created when they press Pay.
    if ("orderId" in r || r.needsAddress) completed++; else waiting++;
  }
  return { completed, waiting };
}
