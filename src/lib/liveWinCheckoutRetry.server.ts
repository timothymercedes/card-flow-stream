import type Stripe from "stripe";

/** Keep the original key: a refreshed expiry must never fork another payable session. */
export async function createLiveWinCheckout(
  sessions: Pick<Stripe["checkout"]["sessions"], "create" | "list">,
  params: Stripe.Checkout.SessionCreateParams,
  idempotencyKey: string,
): Promise<Stripe.Checkout.Session> {
  try {
    return await sessions.create(params, { idempotencyKey });
  } catch (error) {
    if (!(error instanceof Error) || !("type" in error) || error.type !== "StripeIdempotencyError") throw error;
    if (typeof params.customer !== "string" || typeof params.expires_at !== "number") throw error;
    // The first open owns the expiry. Look up only this customer's recent sessions;
    // retrying the original key lets Stripe verify ALL other parameters still match.
    // If no match is found, fail closed rather than generate another key/payment.
    const recent = await sessions.list({ customer: params.customer, limit: 100 });
    for (const session of recent.data) {
      if (session.metadata?.["userId"] !== params.metadata?.["userId"] ||
          session.metadata?.["order_ids"] !== params.metadata?.["order_ids"] ||
          session.return_url !== params.return_url ||
          session.expires_at > params.expires_at ||
          session.expires_at < params.expires_at - 24 * 60 * 60) continue;
      try {
        return await sessions.create({ ...params, expires_at: session.expires_at }, { idempotencyKey });
      } catch (retryError) {
        if (!(retryError instanceof Error) || !("type" in retryError) || retryError.type !== "StripeIdempotencyError") throw retryError;
      }
    }
    throw error;
  }
}