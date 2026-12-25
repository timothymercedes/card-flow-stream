import { describe, expect, it } from 'vitest';
import { formatDuration, showDurationSeconds, summarizeShowOrders } from './liveShowSummary';
const row = (o: Partial<Parameters<typeof summarizeShowOrders>[0][number]>) => ({ amount: 10, quantity: 1, payment_status: 'paid', status: 'pending', commission_amount: null, commission_rate: 0.08, seller_processing_fee_cents: null, seller_payout_amount: null, shipped_at: null, ...o });
describe('end-of-show summary', () => {
  it('adds up only sales that still stand', () => {
    const s = summarizeShowOrders([row({ amount: 20, quantity: 2 }), row({ amount: 5, payment_status: 'pending' }), row({ status: 'cancelled' }), row({ payment_status: 'refunded' }), row({ is_giveaway: true })]);
    expect(s).toMatchObject({ orders: 1, items: 2, grossCents: 2000, feesCents: 160, netCents: 1840, pendingPayments: 1, toShip: 1 });
  });
  it('never counts an authorized or processing win as money earned', () => {
    expect(summarizeShowOrders([row({payment_status:'authorized'}),row({payment_status:'processing'}),row({payment_status:'failed'})])).toMatchObject({orders:0,grossCents:0,feesCents:0,netCents:0,processingPayments:2,pendingPayments:1});
  });
  it('uses the recorded commission and payout when they exist', () => {
    expect(summarizeShowOrders([row({ amount: 100, commission_amount: 5, seller_processing_fee_cents: 320, seller_payout_amount: 91.8 })])).toMatchObject({ feesCents: 820, netCents: 9180 });
  });
  it('reports an empty show as zero sales, not an error', () => {
    expect(summarizeShowOrders([])).toMatchObject({ orders: 0, grossCents: 0, pendingPayments: 0 });
  });
  it('never invents a duration', () => {
    expect(showDurationSeconds(null, '2026-12-16T15:00:00Z')).toBeNull();
    expect(showDurationSeconds('2026-12-16T14:00:00Z', '2026-12-16T15:01:05Z')).toBe(3665);
    expect(formatDuration(3665)).toBe('1h 1m');
    expect(formatDuration(null)).toBe('—');
  });
});
