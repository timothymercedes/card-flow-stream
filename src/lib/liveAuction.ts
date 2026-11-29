export type InstantWinResult = {
  ok: true;
  instant_win: true;
  winner_id: string;
  amount: number | string;
  order_id?: string | null;
  already_finalized?: boolean;
};

type Rpc = (name: 'buy_live_auction_now', args: { _stream_id: string }) => Promise<{ data: unknown; error: { message: string } | null }>;

export async function purchaseLiveAuctionNow(
  rpc: Rpc,
  input: { streamId: string; buyerId: string; expectedPrice: number },
): Promise<InstantWinResult> {
  const { data, error } = await rpc('buy_live_auction_now', { _stream_id: input.streamId });
  if (error) throw new Error(error.message);
  const result = data as Partial<InstantWinResult> | null;
  if (!result?.ok || result.instant_win !== true || result.winner_id !== input.buyerId || Number(result.amount) !== input.expectedPrice) {
    throw new Error('Instant-win was not confirmed. No purchase was assumed; refresh the auction before retrying.');
  }
  return result as InstantWinResult;
}
