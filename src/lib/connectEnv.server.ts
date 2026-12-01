import type Stripe from "stripe";
import { getRequest } from "@tanstack/react-start/server";
import { connectEnvForHost, type ConnectEnv } from "./connectStatus";
import { getStripe, getTestStripe } from "./stripe.server";

/** Decided from the request's own address, never from caller input or forwarded headers. */
export function currentConnectEnv(): ConnectEnv {
  let host = "";
  try { host = new URL(getRequest().url).hostname; } catch { host = ""; }
  return connectEnvForHost(import.meta.env.DEV === true, host);
}

/** Test mode uses only the dedicated test key and never falls back to the live key. */
export function connectStripe(env: ConnectEnv): Stripe {
  return env === "live" ? getStripe() : getTestStripe();
}
