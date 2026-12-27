import type Stripe from "stripe";

/** A saved-card binding is useful only after Stripe independently proves its owner. */
export async function marketplaceCustomer(
  stripe: Stripe,
  userId: string,
  email: string | null | undefined,
  environment: "sandbox" | "live",
  savedCustomerId: string | null,
) {
  if (!/^[a-zA-Z0-9_-]+$/.test(userId)) throw new Error("Payment access unavailable.");
  const quick = { timeout: 20_000 };
  const owns = (customer: Stripe.Customer | Stripe.DeletedCustomer) => {
    if (customer.deleted) return false;
    const current = customer.metadata["userId"], legacy = customer.metadata["user_id"];
    return (current === userId || legacy === userId)
      && (!current || current === userId) && (!legacy || legacy === userId);
  };
  // Never read a production saved-card identifier through the test payment account.
  if (savedCustomerId && environment === "live") {
    const saved = await stripe.customers.retrieve(savedCustomerId, {}, quick);
    if (saved.id !== savedCustomerId || !owns(saved)) throw new Error("Payment method ownership could not be verified.");
    return saved.id;
  }
  const found = await stripe.customers.search({ query: `metadata['userId']:'${userId}'`, limit: 100 }, quick);
  if (found.has_more) throw new Error("Payment account could not be confirmed. Please try again.");
  const existing = found.data.filter(owns).sort((a, b) => a.created - b.created || a.id.localeCompare(b.id))[0];
  if (existing) return existing.id;
  const created = await stripe.customers.create({
    ...(email ? { email } : {}), metadata: { userId },
  }, { idempotencyKey: `customer:${environment}:${userId}`, ...quick });
  return created.id;
}