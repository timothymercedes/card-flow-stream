/** Real test-mode provider calls + disposable local SQL; no shared records or webhook endpoint. */
import { execFile, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { createStripeClient } from '../../src/lib/stripe.server';
import { isolatedStripeGateway } from './stripe-sandbox.review';
import { preparePurchase, settleSignedNotification, type PaymentStore, type PendingPurchase } from './payment-boundaries.review';

const enabled = process.env['ISOLATED_STRIPE_TEST'] === '1';
const literal = (s: string) => `'${s.replaceAll("'", "''")}'`;
const execute = promisify(execFile);
async function sqlAsync(statement: string): Promise<string> {
  const host = process.env['PGHOST'];
  if (!host?.startsWith('/tmp/') || process.env['PGDATABASE'] !== 'postgres') throw new Error('Disposable local SQL required');
  const { stdout } = await execute('psql', ['-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-c', statement]);
  return stdout.trim();
}
function sql(statement: string): string {
  const host = process.env['PGHOST'];
  if (!host?.startsWith('/tmp/') || process.env['PGDATABASE'] !== 'postgres') throw new Error('Disposable local SQL required');
  return execFileSync('psql', ['-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-c', statement], { encoding: 'utf8' }).trim();
}
function readPurchase(id: string): PendingPurchase {
  const row = JSON.parse(sql(`SELECT row_to_json(p) FROM public.review_payment_purchases p WHERE id=${literal(id)}`));
  return { id: row.id, kind: row.kind, buyerId: row.buyer_id, sellerId: row.seller_id,
    amountCents: Number(row.amount_cents), currency: 'usd', environment: row.environment,
    state: row.state, intentId: row.intent_id };
}
const store: PaymentStore = {
  reserve: async (kind, ref, caller) => readPurchase(sql(`SELECT public.review_reserve_purchase(${literal(kind)},${literal(ref)},${literal(caller)})`)),
  bind: async (id, intent) => { sql(`SELECT public.review_bind_purchase(${literal(id)},${literal(intent.id)})`); },
  settleVerified: async (event, intent) => {
    const m = intent.metadata;
    const purchase = m['purchase_id']; const buyer = m['buyer_id']; const seller = m['seller_id']; const kind = m['kind'];
    if (!purchase || !buyer || !seller || !kind) throw new Error('Missing payment binding');
    const result = await sqlAsync(`SELECT public.review_settle_verified(${literal(event)},${literal(purchase)},${literal(intent.id)},${literal(buyer)},${literal(seller)},${literal(kind)},${intent.amount},${literal(intent.currency)},${intent.livemode})`);
    return { duplicate: result === 't' };
  },
};

describe.skipIf(!enabled)('isolated real Stripe test-mode payments', () => {
  it.each(['seller_offer', 'buyer_counter', 'auction'] as const)('%s binds before capture and settles only through verified atomic notification', async kind => {
    const stripe = createStripeClient('sandbox');
    const source = randomUUID(); const buyer = randomUUID(); const seller = randomUUID();
    // Synthetic local-only accounting; this is NOT the app fee/commission allocator.
    sql(`INSERT INTO public.review_payment_sources VALUES(${literal(source)},${literal(kind)},${literal(buyer)},${literal(seller)},50,0,'open')`);
    const secret = `whsec_isolated_${randomUUID()}`;
    const gateway = isolatedStripeGateway(secret);
    const caller = kind === 'seller_offer' ? seller : buyer;
    const prepared = await preparePurchase(kind, source, caller, store, gateway);
    expect(readPurchase(prepared.purchaseId).state).toBe('pending');
    const repeated = await preparePurchase(kind, source, caller, store, gateway);
    expect(repeated.paymentIntentId).toBe(prepared.paymentIntentId);
    const initial = await stripe.paymentIntents.retrieve(prepared.paymentIntentId);
    expect(initial.livemode).toBe(false);
    expect(initial.status).toBe('requires_payment_method');
    expect(initial.transfer_data).toBeNull();
    try {
      const authorized = await stripe.paymentIntents.confirm(initial.id, { payment_method: 'pm_card_visa' });
      expect(authorized.status).toBe('requires_capture');
      expect(readPurchase(prepared.purchaseId).state).toBe('pending');
      const captured = await stripe.paymentIntents.capture(initial.id, {}, { idempotencyKey: `isolated:capture:${source}` });
      expect(captured.status).toBe('succeeded');
      const chargeId = typeof captured.latest_charge === 'string' ? captured.latest_charge : captured.latest_charge?.id;
      if (!chargeId) throw new Error('Stripe did not return a charge');
      const charge = await stripe.charges.retrieve(chargeId);
      expect(charge.livemode).toBe(false); expect(charge.paid).toBe(true); expect(charge.amount).toBe(50);
      expect(readPurchase(prepared.purchaseId).state).toBe('pending');
      expect(sql(`SELECT state FROM public.review_payment_sources WHERE id=${literal(source)}`)).toBe('open');
      // A real Stripe-created event, with a LOCAL signature fixture, not an actual delivery.
      let event;
      for (let attempt = 0; attempt < 8; attempt++) {
        const events = await stripe.events.list({ type: 'payment_intent.succeeded', limit: 30 });
        event = events.data.find(e => e.type === 'payment_intent.succeeded' && e.data.object.id === initial.id);
        if (event) break;
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      if (!event) throw new Error('Stripe success event unavailable');
      const raw = JSON.stringify(event);
      const signature = stripe.webhooks.generateTestHeaderString({ payload: raw, secret });
      await expect(settleSignedNotification(raw + ' ', signature, gateway, store)).rejects.toThrow();
      expect(readPurchase(prepared.purchaseId).state).toBe('pending');
      sql(`CREATE FUNCTION public.review_reject_ledger() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Required ledger unavailable'; END $$;
        CREATE TRIGGER review_reject_ledger BEFORE INSERT ON public.review_payment_ledger FOR EACH ROW EXECUTE FUNCTION public.review_reject_ledger()`);
      try {
        await expect(settleSignedNotification(raw, signature, gateway, store)).rejects.toThrow();
        expect(readPurchase(prepared.purchaseId).state).toBe('pending');
        expect(sql(`SELECT state FROM public.review_payment_sources WHERE id=${literal(source)}`)).toBe('open');
        expect(sql(`SELECT count(*) FROM public.review_payment_events WHERE purchase_id=${literal(prepared.purchaseId)}`)).toBe('0');
      } finally {
        sql('DROP TRIGGER review_reject_ledger ON public.review_payment_ledger; DROP FUNCTION public.review_reject_ledger()');
      }
      const results = await Promise.all([settleSignedNotification(raw, signature, gateway, store), settleSignedNotification(raw, signature, gateway, store)]);
      expect(results).toContainEqual({ duplicate: false }); expect(results).toContainEqual({ duplicate: true });
      expect(readPurchase(prepared.purchaseId).state).toBe('paid');
      expect(sql(`SELECT count(*) FROM public.review_payment_ledger WHERE purchase_id=${literal(prepared.purchaseId)}`)).toBe('1');
      expect(sql(`SELECT state FROM public.review_payment_sources WHERE id=${literal(source)}`)).toBe('sold');
      await expect(preparePurchase(kind, source, caller, store, gateway)).rejects.toThrow();
    } finally {
      // Retain test charge/event evidence; cancel only our own still-unpaid authorization.
      const current = await stripe.paymentIntents.retrieve(initial.id);
      if (current.status !== 'succeeded' && current.status !== 'canceled') await stripe.paymentIntents.cancel(initial.id);
    }
  }, 60000);
  it.each(['pm_card_chargeDeclined', 'pm_card_threeDSecure2Required'])('%s never settles local purchase or inventory', async paymentMethod => {
    const stripe = createStripeClient('sandbox'); const source = randomUUID(); const buyer = randomUUID(); const seller = randomUUID();
    sql(`INSERT INTO public.review_payment_sources VALUES(${literal(source)},'auction',${literal(buyer)},${literal(seller)},50,0,'open')`);
    const gateway = isolatedStripeGateway(`whsec_isolated_${randomUUID()}`);
    const prepared = await preparePurchase('auction', source, buyer, store, gateway);
    try {
      if (paymentMethod === 'pm_card_chargeDeclined') {
        await expect(stripe.paymentIntents.confirm(prepared.paymentIntentId, { payment_method: paymentMethod })).rejects.toMatchObject({ code: 'card_declined' });
      } else {
        const result = await stripe.paymentIntents.confirm(prepared.paymentIntentId, { payment_method: paymentMethod });
        expect(result.status).toBe('requires_action');
      }
      expect(readPurchase(prepared.purchaseId).state).toBe('pending');
      expect(sql(`SELECT state FROM public.review_payment_sources WHERE id=${literal(source)}`)).toBe('open');
      expect(sql(`SELECT count(*) FROM public.review_payment_ledger WHERE purchase_id=${literal(prepared.purchaseId)}`)).toBe('0');
    } finally {
      await stripe.paymentIntents.cancel(prepared.paymentIntentId);
    }
  }, 60000);
});