// Server only: the card-processor check for unpaid Live win expiry, on the app's real payment clients.
// It runs only when expiry itself is switched on (UNPAID_WIN_EXPIRY_RELEASED), which stays off until the Owner
// authorises activation.
import type Stripe from 'stripe';
import { allAccountsClear, type CheckSession, type ProcessorPort } from './unpaidWinProviderCheck';
import type { ExpiryCloser } from './unpaidWinExpiry.server';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idOf = (v: unknown) => (typeof v === 'string' ? v : v && typeof v === 'object' && 'id' in v && typeof (v as { id: unknown }).id === 'string' ? (v as { id: string }).id : null);

export function stripePort(stripe: Stripe): ProcessorPort {
  return {
    async customersForUser(userId) {
      if (!UUID.test(userId)) throw new Error('bad buyer');
      const found = await stripe.customers.search({ query: `metadata['userId']:'${userId}'`, limit: 100 });
      if (found.has_more) throw new Error('too many customers');
      return found.data.filter((c) => c.metadata?.['userId'] === userId).map((c) => c.id);
    },
    async sessionsForCustomer(customerId) {
      const page = await stripe.checkout.sessions.list({ customer: customerId, limit: 100 });
      const sessions: CheckSession[] = page.data.map((s) => ({
        id: s.id, status: s.status ?? null, payment_intent: idOf(s.payment_intent),
        orderIds: [...String(s.metadata?.['order_ids'] ?? '').split(','), String(s.metadata?.['order_id'] ?? '')].map((x) => x.trim()).filter(Boolean),
      }));
      return { sessions, complete: !page.has_more };
    },
    async expireSession(id) { return (await stripe.checkout.sessions.expire(id)).status ?? null; },
    async intentsForOrder(orderId) {
      if (!UUID.test(orderId)) throw new Error('bad order');
      const found = await stripe.paymentIntents.search({ query: `metadata['order_id']:'${orderId}'`, limit: 100 });
      if (found.has_more) throw new Error('too many payments');
      return found.data.map((p) => p.id);
    },
    async intentStatus(id) { return (await stripe.paymentIntents.retrieve(id)).status ?? null; },
    async cancelIntent(id) { return (await stripe.paymentIntents.cancel(id)).status ?? null; },
  };
}

/**
 * The check the scheduled job hands to the expiry step. Every payment account an unpaid win could have been paid
 * on is asked: the saved-card account and each checkout account. Where one of them cannot be reached (as in a
 * preview, which refuses the real account), the answer is "not clear" and nothing expires.
 */
export function unpaidWinProcessorCheck(): ExpiryCloser {
  return async (buyerId, orderId, intentId) => {
    let clients: Stripe[];
    try {
      const { checkoutStripes, getStripe } = await import('./paymentClients.server');
      clients = [getStripe(), ...checkoutStripes()];
    } catch { return { ok: false, code: 'provider_unavailable' }; }
    return allAccountsClear(clients.map(stripePort), { buyerId, orderId, intentId });
  };
}
