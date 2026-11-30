/** Isolated candidate only; never imported by application routes. */
import { createStripeClient } from '../../src/lib/stripe.server';
import type Stripe from 'stripe';
import type { Gateway, GatewayIntent } from './payment-boundaries.review';

export function projectIntent(intent: Stripe.PaymentIntent): GatewayIntent {
  return { id: intent.id, amount: intent.amount, currency: intent.currency, livemode: intent.livemode,
    status: intent.status, metadata: intent.metadata };
}

export function isolatedStripeGateway(signingSecret: string): Gateway {
  // Explicit sandbox only; there is no live environment parameter or Connect transfer.
  const stripe = createStripeClient('sandbox');
  return {
    environment: 'test',
    create: async input => projectIntent(await stripe.paymentIntents.create({
      amount: input.amount, currency: input.currency, metadata: input.metadata,
      payment_method_types: ['card'], capture_method: 'manual',
      // Reserve/bind BEFORE confirmation or capture. A crash cannot leave an unbound charge.
    }, { idempotencyKey: input.idempotencyKey })),
    verify: async (raw, signature) => {
      const event = await stripe.webhooks.constructEventAsync(raw, signature, signingSecret);
      if (event.livemode) throw new Error('Live notification refused.');
      if (!event.type.startsWith('payment_intent.')) throw new Error('Not a payment intent event.');
      const intent = event.data.object as Stripe.PaymentIntent;
      if (intent.object !== 'payment_intent') throw new Error('Invalid payment intent event.');
      return { id: event.id, type: event.type, livemode: event.livemode, intent: projectIntent(intent) };
    },
  };
}