/** The caller's authenticated client is mandatory; RLS determines every countable row. */
export async function readCollectionAvailability(callerDb: any, setName: string, viewerId: string, nowIso: string): Promise<{ listings: { tcg_number: string | null; is_auction: boolean }[]; tradeables: { tcg_number: string | null }[] }> {
  const [listings, trades] = await Promise.all([
    callerDb.from("listings").select("tcg_number,is_auction").eq("tcg_set", setName)
      .eq("is_demo", false).gt("expires_at", nowIso).limit(2000),
    callerDb.from("vault_cards").select("tcg_number").eq("tcg_set", setName)
      .eq("is_sold", false).neq("user_id", viewerId)
      .or("accept_trades.eq.true,trade_plus_cash.eq.true,accept_offers.eq.true").limit(2000),
  ]);
  if (listings.error || trades.error) throw new Error("Availability is unavailable.");
  return { listings: listings.data ?? [], tradeables: trades.data ?? [] };
}