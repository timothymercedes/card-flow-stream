import type Stripe from "stripe";
import type { ConnectEnv } from "./connectStatus";
import { currentPaymentMode, getStripe, getTestStripe } from "./paymentClients.server";

/** Decided from the request's own address, never from caller input or forwarded headers. */
export function currentConnectEnv(): ConnectEnv {
  return currentPaymentMode();
}

/** Test mode uses only the dedicated test key and never falls back to the live key. */
export function connectStripe(env: ConnectEnv): Stripe {
  return env === "live" ? getStripe() : getTestStripe();
}
