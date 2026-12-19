import { describe, expect, it } from 'vitest';
import { allAccountsClear, processorAllClear, type CheckSession, type ProcessorPort } from '@/lib/unpaidWinProviderCheck';

const ORDER = 'order-1', BUYER = 'buyer-1';
function port(o: { sessions?: CheckSession[]; complete?: boolean; intents?: Record<string, string>; orderIntents?: string[]; expireTo?: string; cancelTo?: string; fail?: boolean } = {}) {
  const calls: string[] = [];
  const intents = { ...(o.intents ?? {}) };
  const p: ProcessorPort = {
    customersForUser: async () => { if (o.fail) throw new Error('down'); return ['cus_1']; },
    sessionsForCustomer: async () => ({ sessions: o.sessions ?? [], complete: o.complete ?? true }),
    expireSession: async (id) => { calls.push(`expire:${id}`); return o.expireTo ?? 'expired'; },
    intentsForOrder: async () => o.orderIntents ?? [],
    intentStatus: async (id) => intents[id] ?? null,
    cancelIntent: async (id) => { calls.push(`cancel:${id}`); const to = o.cancelTo ?? 'canceled'; intents[id] = to; return to; },
  };
  return { p, calls };
}
const input = { buyerId: BUYER, orderId: ORDER, intentId: null as string | null };
const session = (over: Partial<CheckSession>): CheckSession => ({ id: 'cs_1', status: 'open', payment_intent: null, orderIds: [ORDER], ...over });

describe('card-processor check before an unpaid Live win may expire', () => {
  it('is clear when the processor knows nothing about the order', async () => {
    expect(await processorAllClear(port().p, input)).toEqual({ ok: true });
  });
  it('never expires a paid order', async () => {
    const { p, calls } = port({ intents: { pi_1: 'succeeded' } });
    expect(await processorAllClear(p, { ...input, intentId: 'pi_1' })).toEqual({ ok: false, code: 'paid_or_processing' });
    expect(calls).toEqual([]);
  });
  it('never expires an order whose payment is processing or held on the card', async () => {
    expect(await processorAllClear(port({ intents: { pi_1: 'processing' } }).p, { ...input, intentId: 'pi_1' })).toEqual({ ok: false, code: 'paid_or_processing' });
    const held = port({ intents: { pi_1: 'requires_capture' } });
    expect(await processorAllClear(held.p, { ...input, intentId: 'pi_1' })).toEqual({ ok: false, code: 'paid_or_processing' });
    expect(held.calls).toEqual([]);
  });
  it('never expires an order whose payment page was completed, even before the payment notice arrives', async () => {
    const { p, calls } = port({ sessions: [session({ status: 'complete', payment_intent: 'pi_9' })], intents: { pi_9: 'succeeded' } });
    expect(await processorAllClear(p, input)).toEqual({ ok: false, code: 'checkout_completed' });
    expect(calls).toEqual([]);
  });
  it('finds a payment the order row does not know about', async () => {
    expect(await processorAllClear(port({ orderIntents: ['pi_lost'], intents: { pi_lost: 'succeeded' } }).p, input)).toEqual({ ok: false, code: 'paid_or_processing' });
  });
  it('closes an open payment page and cancels an unfinished payment before answering clear', async () => {
    const { p, calls } = port({ sessions: [session({ payment_intent: 'pi_2' })], intents: { pi_2: 'requires_payment_method', pi_3: 'requires_action' }, orderIntents: ['pi_3'] });
    expect(await processorAllClear(p, input)).toEqual({ ok: true });
    expect(calls).toEqual(['expire:cs_1', 'cancel:pi_2', 'cancel:pi_3']);
  });
  it('is not clear when a payment page could not be closed or a payment could not be cancelled', async () => {
    expect(await processorAllClear(port({ sessions: [session({})], expireTo: 'complete' }).p, input)).toEqual({ ok: false, code: 'payment_page_still_open' });
    expect(await processorAllClear(port({ intents: { pi_1: 'requires_payment_method' }, cancelTo: 'processing' }).p, { ...input, intentId: 'pi_1' })).toEqual({ ok: false, code: 'payment_not_cancelled' });
  });
  it('a paid order found late leaves its own open payment page untouched', async () => {
    const { p, calls } = port({ sessions: [session({})], orderIntents: ['pi_paid'], intents: { pi_paid: 'succeeded' } });
    expect(await processorAllClear(p, input)).toEqual({ ok: false, code: 'paid_or_processing' });
    expect(calls).toEqual([]);
  });
  it("leaves another order's payment page and payment alone", async () => {
    const { p, calls } = port({ sessions: [session({ id: 'cs_other', orderIds: ['order-2'], payment_intent: 'pi_other' })], intents: { pi_other: 'requires_payment_method' } });
    expect(await processorAllClear(p, input)).toEqual({ ok: true });
    expect(calls).toEqual([]);
  });
  it('is not clear on any doubt: unreadable processor, unknown state, or more payment pages than were read', async () => {
    expect(await processorAllClear(port({ fail: true }).p, input)).toEqual({ ok: false, code: 'provider_error' });
    expect(await processorAllClear(port({ intents: { pi_1: 'something_new' } }).p, { ...input, intentId: 'pi_1' })).toEqual({ ok: false, code: 'unknown_payment_state' });
    expect(await processorAllClear(port({ intents: {} }).p, { ...input, intentId: 'pi_missing' })).toEqual({ ok: false, code: 'unknown_payment_state' });
    expect(await processorAllClear(port({ complete: false }).p, input)).toEqual({ ok: false, code: 'too_many_payment_pages' });
    expect(await processorAllClear(port({ sessions: [session({ status: null })] }).p, input)).toEqual({ ok: false, code: 'unknown_payment_page_state' });
  });
  it('closes nothing on the first account when a later account is not clear', async () => {
    const first = port({ sessions: [session({ payment_intent: 'pi_2' })], intents: { pi_2: 'requires_payment_method' } });
    const second = port({ orderIntents: ['pi_x'], intents: { pi_x: 'succeeded' } });
    expect(await allAccountsClear([first.p, second.p], input)).toEqual({ ok: false, code: 'paid_or_processing' });
    expect(first.calls).toEqual([]);
    const down = port({ fail: true });
    expect(await allAccountsClear([first.p, down.p], input)).toEqual({ ok: false, code: 'provider_error' });
    expect(first.calls).toEqual([]);
  });
  it('needs every payment account to agree, and no account means no answer', async () => {
    expect(await allAccountsClear([], input)).toEqual({ ok: false, code: 'provider_unavailable' });
    expect(await allAccountsClear([port().p, port({ orderIntents: ['pi_x'], intents: { pi_x: 'succeeded' } }).p], input)).toEqual({ ok: false, code: 'paid_or_processing' });
    expect(await allAccountsClear([port().p, port().p], input)).toEqual({ ok: true });
  });
});
