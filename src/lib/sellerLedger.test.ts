import { describe, expect, it } from 'vitest';
import { attachSellerCommission } from './sellerLedger';

function database(result: { data: any; error: any }) {
  return {
    from: (_table: string) => ({
      select: (_columns: string) => ({
        eq: (_column: string, _seller: string) => ({
          in: async (_column: string, _ids: string[]) => result,
        }),
      }),
    }),
  } as any;
}

describe('seller commission ledger join', () => {
  it('uses the authoritative 50-cent allocation instead of the order zero placeholder', async () => {
    const [order] = await attachSellerCommission(database({ data: [{ order_id: 'order-1', commission_cents: 50 }], error: null }), [{ id: 'order-1', platform_fee_cents: 0 }], 'seller-1');
    expect(order.platform_fee_cents).toBe(50);
  });
  it('preserves orders without an allocation and fails closed on read errors', async () => {
    const rows = await attachSellerCommission(database({ data: [], error: null }), [{ id: 'legacy', platform_fee_cents: 0 }], 'seller-1');
    expect(rows[0].platform_fee_cents).toBe(0);
    await expect(attachSellerCommission(database({ data: null, error: { message: 'denied' } }), [{ id: 'order-1' }], 'seller-1')).rejects.toThrow('Commission records could not be loaded.');
  });
});
