import { loadStripe, type Stripe } from "@stripe/stripe-js";
import { getCheckoutBrowserKey, getConnectEnvironment } from "./stripe-connect.functions";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { checkoutEnvironmentForStatus } from "./paymentConfirmation";

export function useCheckoutEnvironment(): "sandbox" | "live" | null {
  const getEnvironment = useServerFn(getConnectEnvironment);
  const [environment, setEnvironment] = useState<"sandbox" | "live" | null>(null);
  useEffect(() => {
    let active = true;
    void getEnvironment().then((status) => { if (active) setEnvironment(checkoutEnvironmentForStatus(status)); })
      .catch(() => { if (active) setEnvironment(null); });
    return () => { active = false; };
  }, [getEnvironment]);
  return environment;
}

const cache = new Map<string, Promise<Stripe | null>>();
/**
 * Stripe.js for an embedded checkout. The key comes from the server so the page and the server always use
 * the same payment account; a failed lookup is not remembered, so a later try can succeed.
 */
export function checkoutStripeJs(environment: "sandbox" | "live"): Promise<Stripe | null> {
  let p = cache.get(environment);
  if (!p) {
    p = getCheckoutBrowserKey({ data: { environment } }).then((r) => {
      if ("error" in r) throw new Error(r.error);
      return loadStripe(r.publishableKey);
    });
    p.catch(() => cache.delete(environment));
    cache.set(environment, p);
  }
  return p;
}
/** Environment named by the build's client token; a missing or unknown token means no checkout. */
export function buildCheckoutEnvironment(): "sandbox" | "live" | null {
  const token = String(import.meta.env["VITE_PAYMENTS_CLIENT_TOKEN"] ?? "");
  return token.startsWith("pk_test_") ? "sandbox" : token.startsWith("pk_live_") ? "live" : null;
}
