import { describe, expect, it, vi } from 'vitest';
import { purchaseLiveAuctionNow } from './liveAuction';

const input = { streamId: 'stream-1', buyerId: 'buyer-1', expectedPrice: 100 };

describe('atomic live instant-win client', () => {
  it('calls only the dedicated RPC with the stream id', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { ok: true, instant_win: true, winner_id: 'buyer-1', amount: 100, order_id: 'order-1' }, error: null });
    await expect(purchaseLiveAuctionNow(rpc, input)).resolves.toMatchObject({ order_id: 'order-1', amount: 100 });
    expect(rpc).toHaveBeenCalledWith('buy_live_auction_now', { _stream_id: 'stream-1' });
  });

  it('surfaces database denial without assuming a winner', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { message: 'Auction timer has not expired' } });
    await expect(purchaseLiveAuctionNow(rpc, input)).rejects.toThrow('Auction timer has not expired');
  });

  it('rejects a mismatched winner or amount', async () => {
    for (const data of [
      { ok: true, instant_win: true, winner_id: 'other-buyer', amount: 100 },
      { ok: true, instant_win: true, winner_id: 'buyer-1', amount: 120 },
      { ok: true, winner_id: 'buyer-1', amount: 100 },
    ]) {
      await expect(purchaseLiveAuctionNow(vi.fn().mockResolvedValue({ data, error: null }), input)).rejects.toThrow('not confirmed');
    }
  });
});
