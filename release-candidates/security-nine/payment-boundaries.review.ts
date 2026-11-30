/** Review-only contracts. No Stripe client, credentials or application imports. */
export type PurchaseKind = 'seller_offer' | 'buyer_counter' | 'auction';
export type PendingPurchase = {
  id: string; kind: PurchaseKind; buyerId: string; sellerId: string; amountCents: number;
  currency: 'usd'; environment: 'test'; state: 'pending' | 'paid' | 'refunded' | 'closed'; intentId: string | null;
};
export type GatewayIntent = { id: string; amount: number; currency: string; livemode: boolean; status: string; metadata: Record<string, string> };
export type Gateway = {
  environment: 'test' | 'live';
  create: (input: { amount: number; currency: 'usd'; metadata: Record<string, string>; idempotencyKey: string }) => Promise<GatewayIntent>;
  // Production adapter MUST call the provider's signature verifier, never parse unsigned JSON.
  verify: (raw: string, signature: string) => Promise<{ id: string; type: string; livemode: boolean; intent: GatewayIntent }>;
};
export type PaymentStore = {
  // Required service-only transaction: derive parties, price and winner eligibility; row-lock item;
  // reserve one pending purchase by kind/ref; no browser-supplied prices or participant identifiers.
  reserve: (kind: PurchaseKind, ref: string, callerId: string) => Promise<PendingPurchase>;
  bind: (purchaseId: string, intent: GatewayIntent) => Promise<void>;
  // Required atomic RPC: lock purchase+inventory; validate every field again; dedupe event/intent;
  // write mandatory ledger, commission and paid+sold transitions together. Throw = full rollback.
  settleVerified: (eventId: string, intent: GatewayIntent) => Promise<{ duplicate: boolean }>;
};

export async function preparePurchase(kind: PurchaseKind, ref: string, callerId: string, store: PaymentStore, gateway: Gateway) {
  if (!callerId) throw new Error('Sign in to purchase.');
  if (gateway.environment !== 'test') throw new Error('Live payments remain disabled in this review.');
  const pending = await store.reserve(kind, ref, callerId);
  if (pending.environment !== 'test') throw new Error('Production purchase refused.');
  if (pending.kind !== kind || (kind === 'seller_offer' ? pending.sellerId : pending.buyerId) !== callerId) throw new Error('Not your purchase.');
  if (pending.state !== 'pending') throw new Error('Settled or closed purchase remains unchanged.');
  if (!Number.isSafeInteger(pending.amountCents) || pending.amountCents <= 0) throw new Error('Invalid purchase amount.');
  const intent = await gateway.create({
    amount: pending.amountCents, currency: 'usd', idempotencyKey: `review:${kind}:${pending.id}`,
    metadata: { purchase_id: pending.id, buyer_id: pending.buyerId, seller_id: pending.sellerId, kind, environment: 'test' },
  });
  if (intent.livemode || intent.amount !== pending.amountCents || intent.currency !== 'usd'
    || intent.metadata['purchase_id'] !== pending.id || intent.metadata['buyer_id'] !== pending.buyerId
    || intent.metadata['seller_id'] !== pending.sellerId || intent.metadata['kind'] !== kind
    || intent.metadata['environment'] !== 'test') throw new Error('Payment identity or amount mismatch.');
  await store.bind(pending.id, intent);
  // A synchronous provider success NEVER changes payment, winner, inventory or commission state.
  return { status: 'processing' as const, purchaseId: pending.id, paymentIntentId: intent.id };
}

export const sellerAcceptOffer = (ref: string, callerId: string, store: PaymentStore, gateway: Gateway) => preparePurchase('seller_offer', ref, callerId, store, gateway);
export const buyerAcceptCounter = (ref: string, callerId: string, store: PaymentStore, gateway: Gateway) => preparePurchase('buyer_counter', ref, callerId, store, gateway);
export const chargeAuctionWinner = (ref: string, callerId: string, store: PaymentStore, gateway: Gateway) => preparePurchase('auction', ref, callerId, store, gateway);
export const retryAuctionCharge = chargeAuctionWinner;

export async function settleSignedNotification(raw: string, signature: string, gateway: Gateway, store: PaymentStore) {
  if (gateway.environment !== 'test' || !signature) throw new Error('Test signature verification required.');
  const event = await gateway.verify(raw, signature);
  if (event.livemode || event.intent.livemode || event.intent.metadata['environment'] !== 'test') throw new Error('Production notification refused.');
  if (event.type !== 'payment_intent.succeeded' || event.intent.status !== 'succeeded') return { ignored: true as const };
  if (!event.id || !event.intent.id || event.intent.currency !== 'usd' || !Number.isSafeInteger(event.intent.amount) || event.intent.amount <= 0) throw new Error('Invalid verified payment.');
  return store.settleVerified(event.id, event.intent);
}

/** Custom promotions already exist: the amount is a budget, not an editable fixed product price. */
export function quotePromotionBudget(amountCents: number, hostMinimumDollars: number) {
  if (!Number.isSafeInteger(amountCents) || amountCents < 100 || amountCents > 50_000) throw new Error('Promotion budget must be $1–$500.');
  if (!Number.isFinite(hostMinimumDollars) || hostMinimumDollars < 0) throw new Error('Invalid host minimum.');
  const minCents = Math.max(100, Math.round(hostMinimumDollars * 100));
  if (amountCents < minCents) throw new Error('Promotion budget is below the host minimum.');
  const dollars = amountCents / 100;
  const minutes = dollars <= 1 ? 5 : dollars <= 5 ? 5 + (dollars - 1) * 2.5 : 15 + (dollars - 5) * 2;
  return { amountCents, durationSeconds: Math.max(60, Math.round(minutes * 60)) };
}