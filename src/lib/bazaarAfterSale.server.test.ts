import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), create: vi.fn() }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: { rpc: mocks.rpc } }));
vi.mock('@/lib/paymentClients.server', () => ({ createStripeClient: () => ({ refunds: { create: mocks.create } }), getStripeErrorMessage: () => 'test provider error' }));
import { refundBazaarOrder } from './bazaarAfterSale.server';
const input = { orderId: 'order', staffId: 'staff', amountCents: 500, reason: 'damaged box', cancelOrder: false };
beforeEach(() => { vi.clearAllMocks(); mocks.rpc.mockImplementation(async (fn: string) => fn === 'bazaar_refund_begin' ? { data: { refund_id: 'reserved', payment_intent: 'pi_test', amount_cents: 500 }, error: null } : { data: 'confirmed', error: null }); });
describe('Bazaar provider-confirmed refunds', () => {
  it('records exactly the reserved cents only after success', async () => {
    mocks.create.mockResolvedValue({ id: 're_test', status: 'succeeded' });
    expect(await refundBazaarOrder(input)).toEqual({ error: null, refundedCents: 500 });
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 500 }), { idempotencyKey: 'bazaar-refund:reserved' });
    expect(mocks.rpc).toHaveBeenCalledWith('bazaar_refund_confirm', { _refund_id: 'reserved', _stripe_refund_id: 're_test' });
  });
  it('pending does not become refunded or put stock back', async () => {
    mocks.create.mockResolvedValue({ id: 're_test', status: 'pending' });
    expect((await refundBazaarOrder(input)).error).toContain('still being confirmed');
    expect(mocks.rpc.mock.calls.map(c => c[0])).toEqual(['bazaar_refund_begin']);
  });
  it('uncertain response preserves the reservation and retry uses the same key', async () => {
    mocks.create.mockRejectedValueOnce(new Error('connection lost')).mockResolvedValue({ id: 're_test', status: 'succeeded' });
    expect((await refundBazaarOrder(input)).error).toContain('not confirmed');
    expect(mocks.rpc.mock.calls.map(c => c[0])).toEqual(['bazaar_refund_begin']);
    expect((await refundBazaarOrder(input)).refundedCents).toBe(500);
    expect(mocks.create.mock.calls.map(c => c[1].idempotencyKey)).toEqual(['bazaar-refund:reserved', 'bazaar-refund:reserved']);
  });
  it('definitively failed refund releases its reservation, not stock', async () => {
    mocks.create.mockResolvedValue({ id: 're_test', status: 'failed' });
    expect((await refundBazaarOrder(input)).error).toContain('did not complete');
    expect(mocks.rpc.mock.calls.map(c => c[0])).toEqual(['bazaar_refund_begin', 'bazaar_refund_failed']);
  });
  it('an over-refund is refused before contacting Stripe', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'OVER_REFUND' } });
    expect((await refundBazaarOrder(input)).error).toContain('more than the buyer paid');
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
