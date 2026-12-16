/** Cross-check provider identity with the caller's server-managed database binding. */
export async function assertCurrentPaymentActor(db: any, userId: string, staff = false) {
  const identity = await db.auth.getUser();
  if (identity.error || !userId || identity.data?.user?.id !== userId) throw new Error("Payment access unavailable.");
  const active = await db.rpc("security_actor_active");
  if (active.error || active.data !== true) throw new Error("Payment access unavailable.");
  if (staff) {
    const roles = await db.rpc("security_current_staff", { _roles: ["owner", "admin"] });
    if (roles.error || roles.data !== true) throw new Error("Admin only");
  }
}

export function assertConnectOwner(account: { id: string; deleted?: unknown; metadata?: Record<string, string> | null }, expectedId: string, sellerId: string) {
  if (!sellerId || account.deleted || account.id !== expectedId || account.metadata?.['seller_id'] !== sellerId) {
    throw new Error("Seller account ownership could not be verified.");
  }
}

export async function verifyConnectOwner(provider: { accounts: { retrieve: (id: string) => Promise<{ id: string; deleted?: unknown; metadata?: Record<string, string> | null }> } }, accountId: string, sellerId: string) {
  const account = await provider.accounts.retrieve(accountId);
  assertConnectOwner(account, accountId, sellerId);
  return account;
}

export function ownedCustomers<T extends { metadata?: Record<string, string> | null }>(customers: T[], userId: string) {
  return customers.filter((customer) => !!userId && customer.metadata?.['userId'] === userId);
}

/** Email never authorizes adopting or relabeling an existing Customer. */
export async function resolveOwnedCustomer(provider: any, userId: string, email: string | null, namespace: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(userId)) throw new Error("Payment access unavailable.");
  const found = await provider.customers.search({ query: `metadata['userId']:'${userId}'`, limit: 20 });
  const matches = ownedCustomers<{ id: string; created: number; metadata: Record<string, string> }>(found.data, userId)
    .sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));
  const existing = matches[0];
  if (existing) return existing.id;
  return (await provider.customers.create({ ...(email && { email }), metadata: { userId } },
    { idempotencyKey: `customer:${namespace}:${userId}` })).id as string;
}

/** A stored offer ID is not authorization to cancel/capture an unrelated intent. */
export async function verifyOfferIntent(provider: any, offer: any, sellerId: string) {
  if (!offer.payment_intent_id || !offer.buyer_id || !offer.queue_item_id || !sellerId) throw new Error("Offer payment ownership could not be verified.");
  const intent = await provider.paymentIntents.retrieve(offer.payment_intent_id);
  const idOf = (value: any) => typeof value === "string" ? value : value?.id;
  // The hold is for the complete price the buyer authorized (auth_amount_cents); its item part must still be the offer.
  const itemCents = Math.round(Number(offer.amount) * 100);
  const expected = offer.auth_amount_cents != null ? Math.round(Number(offer.auth_amount_cents)) : itemCents;
  const statedItem = intent.metadata?.subtotal_cents;
  if (statedItem != null && statedItem !== "" && Number(statedItem) !== itemCents) throw new Error("Offer payment ownership could not be verified.");
  if (intent.id !== offer.payment_intent_id || !Number.isFinite(expected) || expected <= 0 || expected < itemCents || intent.amount !== expected
    || intent.currency !== "usd" || intent.metadata?.buyer_id !== offer.buyer_id
    || intent.metadata?.queue_item_id !== offer.queue_item_id || intent.metadata?.seller_id !== sellerId
    || !["queue_offer", "queue_offer_counter_back", "queue_offer_counter_accept"].includes(intent.metadata?.kind)
    || (intent.metadata?.offer_id && intent.metadata.offer_id !== offer.id)
    || !offer.stripe_customer_id || idOf(intent.customer) !== offer.stripe_customer_id
    || !offer.stripe_payment_method_id || idOf(intent.payment_method) !== offer.stripe_payment_method_id) {
    throw new Error("Offer payment ownership could not be verified.");
  }
  return intent;
}

export function assertBuyerCustomer(customer: { deleted?: unknown; metadata?: Record<string, string> | null }, userId: string) {
  if (!userId || customer.deleted || customer.metadata?.['user_id'] !== userId) throw new Error("Payment method ownership could not be verified.");
}

export async function verifyBuyerPayment(provider: {
  customers: { retrieve: (id: string) => Promise<{ deleted?: unknown; metadata?: Record<string, string> | null }> };
  paymentMethods: { retrieve: (id: string) => Promise<{ id: string; customer: string | { id: string } | null }> };
}, customerId: string, paymentMethodId: string, userId: string) {
  const customer = await provider.customers.retrieve(customerId);
  assertBuyerCustomer(customer, userId);
  const method = await provider.paymentMethods.retrieve(paymentMethodId);
  const attached = typeof method.customer === "string" ? method.customer : method.customer?.id;
  if (method.id !== paymentMethodId || attached !== customerId) throw new Error("Payment method ownership could not be verified.");
}