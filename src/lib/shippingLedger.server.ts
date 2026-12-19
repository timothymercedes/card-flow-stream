// Server-only writes to the shipping ledger. A ledger problem never blocks a payment, a label or a refund:
// the line is skipped, the Owner gets an alert, and the same line can be written again later (one line per
// order, kind and reference, so a repeat never doubles it).
import { buyerPaidLine, buyerRefundLine, postageLine, postageRefundLine, type LedgerEnvironment, type LedgerLine, type LedgerOrder } from './shippingLedger';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (table: string) => any };
const notInstalled = (e: { code?: string } | null) => e?.code === 'PGRST205' || e?.code === '42P01';
const ORDER = 'id,seller_id,shipping_amount,paid_at,payment_status,delivery_choice';

export async function appendShippingLine(db: Db, line: LedgerLine | null): Promise<'recorded' | 'already' | 'skipped' | 'failed'> {
  if (!line) return 'skipped';
  try {
    const { error } = await db.from('shipping_ledger').insert(line);
    if (!error) return 'recorded';
    if (error.code === '23505') return 'already';
    if (notInstalled(error)) return 'skipped';
    console.error('shipping ledger line failed', line.kind, line.order_id, error.code);
    await db.from('financial_integrity_alerts').insert({ severity: 'critical', kind: 'shipping_ledger_not_recorded', order_id: line.order_id, details: { line_kind: line.kind, reference: line.reference, code: error.code ?? null } });
  } catch (e) { console.error('shipping ledger line failed', line.kind, line.order_id, e instanceof Error ? e.message : e); }
  return 'failed';
}
async function orders(db: Db, ids: string[]): Promise<LedgerOrder[]> {
  if (!ids.length) return [];
  const { data, error } = await db.from('orders').select(ORDER).in('id', ids.slice(0, 200));
  return error ? [] : ((data ?? []) as LedgerOrder[]);
}
/** After a payment is confirmed: one line per order for the shipping its buyer paid. */
export async function recordBuyerShippingPaid(db: Db, orderIds: string[], environment: LedgerEnvironment, paymentId: string) {
  try { for (const o of await orders(db, orderIds)) await appendShippingLine(db, buyerPaidLine(o, environment, paymentId)); }
  catch (e) { console.error('shipping ledger (buyer paid) failed', e instanceof Error ? e.message : e); }
}
/** After a label is bought and its cost recorded. */
export async function recordPostagePurchased(db: Db, orderId: string, environment: LedgerEnvironment, transactionId: string | null, costCents: number) {
  try { const [o] = await orders(db, [orderId]); if (o) await appendShippingLine(db, postageLine(o, environment, transactionId, costCents)); }
  catch (e) { console.error('shipping ledger (postage) failed', e instanceof Error ? e.message : e); }
}
/** After the carrier confirms a label refund. The amount and environment come from the purchase line itself. */
export async function recordPostageRefunded(db: Db, orderId: string, transactionId: string) {
  try {
    const { data } = await db.from('shipping_ledger').select('environment,amount_cents').eq('order_id', orderId).eq('kind', 'postage_purchased').eq('reference', `label:${transactionId}`).maybeSingle();
    const [o] = await orders(db, [orderId]);
    if (data && o) await appendShippingLine(db, postageRefundLine(o, data.environment as LedgerEnvironment, transactionId, Number(data.amount_cents)));
  } catch (e) { console.error('shipping ledger (postage refund) failed', e instanceof Error ? e.message : e); }
}
/** After a full refund is confirmed: the shipping returned to the buyer, in the environment the payment was recorded in. */
export async function recordBuyerShippingRefunded(db: Db, orderId: string, refundId: string) {
  try {
    const { data } = await db.from('shipping_ledger').select('environment').eq('order_id', orderId).eq('kind', 'buyer_paid').limit(1);
    const env = (data ?? [])[0]?.environment as LedgerEnvironment | undefined;
    const [o] = await orders(db, [orderId]);
    if (env && o) await appendShippingLine(db, buyerRefundLine(o, env, refundId));
  } catch (e) { console.error('shipping ledger (buyer refund) failed', e instanceof Error ? e.message : e); }
}
