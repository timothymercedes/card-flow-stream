import { describe, expect, it } from 'vitest';
import { buyerPaidLine, buyerRefundLine, ledgerTracks, postageLine, postageRefundLine, unassignedCents, SHIPPING_LEDGER_SINCE } from '@/lib/shippingLedger';
import { appendShippingLine, recordBuyerShippingPaid, recordBuyerShippingRefunded } from '@/lib/shippingLedger.server';

const after = '2026-12-20T10:00:00Z', before = '2026-12-18T23:36:00Z';
const order = { id: 'o1', seller_id: 's1', shipping_amount: 0.8, paid_at: after, payment_status: 'paid' };

describe('shipping ledger lines', () => {
  it('records exactly the shipping the buyer paid', () => {
    expect(buyerPaidLine(order, 'production', 'pi_1')).toEqual({ order_id: 'o1', seller_id: 's1', environment: 'production', kind: 'buyer_paid', amount_cents: 80, funder: 'buyer', reference: 'payment:pi_1' });
  });
  it('never writes an order paid before the ledger existed (PB-001079 was paid Dec 18)', () => {
    expect(Date.parse(before)).toBeLessThan(Date.parse(SHIPPING_LEDGER_SINCE));
    expect(ledgerTracks({ ...order, paid_at: before })).toBe(false);
    expect(buyerPaidLine({ ...order, paid_at: before }, 'production', 'pi_1')).toBeNull();
    expect(postageLine({ ...order, paid_at: before }, 'production', 'tx', 78)).toBeNull();
    expect(buyerRefundLine({ ...order, paid_at: before }, 'production', 're_1')).toBeNull();
  });
  it('writes nothing for an unpaid order, free shipping or Local Pickup', () => {
    expect(buyerPaidLine({ ...order, payment_status: 'awaiting_payment' }, 'production', 'pi_1')).toBeNull();
    expect(buyerPaidLine({ ...order, paid_at: null }, 'production', 'pi_1')).toBeNull();
    expect(buyerPaidLine({ ...order, shipping_amount: 0 }, 'production', 'pi_1')).toBeNull();
  });
  it('postage bought with buyer-paid shipping is not the seller’s cost; with free shipping the seller funds it', () => {
    expect(postageLine(order, 'test', 'tx_1', 455)).toMatchObject({ kind: 'postage_purchased', amount_cents: 455, funder: 'platform', reference: 'label:tx_1', environment: 'test' });
    expect(postageLine({ ...order, shipping_amount: 0 }, 'production', 'tx_1', 455)?.funder).toBe('seller');
    expect(postageLine(order, 'production', null, 455)).toBeNull();
    expect(postageLine(order, 'production', 'tx_1', 0)).toBeNull();
  });
  it('a label refund and a buyer refund are their own lines', () => {
    expect(postageRefundLine(order, 'production', 'tx_1', 455)).toMatchObject({ kind: 'postage_refunded', amount_cents: 455, reference: 'label-refund:tx_1' });
    expect(buyerRefundLine(order, 'production', 're_9')).toMatchObject({ kind: 'buyer_refund', amount_cents: 80, funder: 'buyer', reference: 'full-refund' });
  });
  it('unassigned shipping is what the buyer paid less postage, refunds and Owner decisions; never counted as profit or earnings', () => {
    expect(unassignedCents([{ kind: 'buyer_paid', amount_cents: 80 }])).toBe(80);
    expect(unassignedCents([{ kind: 'buyer_paid', amount_cents: 500 }, { kind: 'postage_purchased', amount_cents: 455 }])).toBe(45);
    expect(unassignedCents([{ kind: 'buyer_paid', amount_cents: 500 }, { kind: 'postage_purchased', amount_cents: 455 }, { kind: 'postage_refunded', amount_cents: 455 }, { kind: 'buyer_refund', amount_cents: 500 }])).toBe(0);
    expect(unassignedCents([{ kind: 'buyer_paid', amount_cents: 80 }, { kind: 'allocation', amount_cents: 80 }])).toBe(0);
    expect(unassignedCents([{ kind: 'buyer_paid', amount_cents: 80 }, { kind: 'seller_funded', amount_cents: 300 }, { kind: 'promotion', amount_cents: 100 }])).toBe(80);
  });
});

function fakeDb(opts: { insertError?: { code: string } | null; orders?: unknown[]; lines?: unknown[] } = {}) {
  const inserted: { table: string; row: Record<string, unknown> }[] = [];
  const db = { from: (table: string) => {
    const q: Record<string, unknown> = {
      insert: async (row: Record<string, unknown>) => { inserted.push({ table, row }); return { error: table === 'shipping_ledger' ? opts.insertError ?? null : null }; },
      select: () => q, in: () => q, eq: () => q, limit: () => q,
      maybeSingle: async () => ({ data: (opts.lines ?? [])[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => unknown) => Promise.resolve(resolve({ data: table === 'orders' ? opts.orders ?? [] : opts.lines ?? [], error: null })),
    };
    return q;
  } };
  return { db, inserted };
}

describe('shipping ledger writes', () => {
  it('writes one line per paid order and skips orders with no shipping charge', async () => {
    const { db, inserted } = fakeDb({ orders: [order, { ...order, id: 'o2', shipping_amount: 0 }] });
    await recordBuyerShippingPaid(db, ['o1', 'o2'], 'production', 'pi_1');
    expect(inserted.map((i) => i.row['order_id'])).toEqual(['o1']);
  });
  it('a repeated payment notice is not an error and writes no alert', async () => {
    const { db, inserted } = fakeDb({ insertError: { code: '23505' } });
    expect(await appendShippingLine(db, buyerPaidLine(order, 'production', 'pi_1'))).toBe('already');
    expect(inserted.filter((i) => i.table === 'financial_integrity_alerts')).toHaveLength(0);
  });
  it('a failed line never throws; the Owner is alerted so it can be written again', async () => {
    const { db, inserted } = fakeDb({ insertError: { code: '57014' } });
    expect(await appendShippingLine(db, buyerPaidLine(order, 'production', 'pi_1'))).toBe('failed');
    expect(inserted.find((i) => i.table === 'financial_integrity_alerts')?.row['kind']).toBe('shipping_ledger_not_recorded');
  });
  it('a refund is written only for an order the ledger already holds, in the same environment', async () => {
    const none = fakeDb({ orders: [order], lines: [] });
    await recordBuyerShippingRefunded(none.db, 'o1', 're_1');
    expect(none.inserted).toHaveLength(0);
    const held = fakeDb({ orders: [order], lines: [{ environment: 'test' }] });
    await recordBuyerShippingRefunded(held.db, 'o1', 're_1');
    expect(held.inserted[0]?.row).toMatchObject({ kind: 'buyer_refund', environment: 'test', amount_cents: 80 });
  });
});
