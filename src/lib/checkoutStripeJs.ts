import { loadStripe, type Stripe } from "@stripe/stripe-js";
import { getCheckoutBrowserKey, getConnectEnvironment } from "./stripe-connect.functions";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { checkoutEnvironmentForStatus } from "./paymentConfirmation";

export function useCheckoutEnvironment(): "sandbox" | "live" | null {
  return useCheckoutEnvironmentState().environment;
}
/**
 * The same answer with its state, for screens that wait on it: "unreachable" (the question got no answer) and
 * "closed" (payments are not ready) are told apart from "checking", so a payment step never waits forever.
 */
export function useCheckoutEnvironmentState(): { environment: "sandbox" | "live" | null; state: "checking" | "ready" | "closed" | "unreachable"; retry: () => void } {
  const getEnvironment = useServerFn(getConnectEnvironment);
  const [environment, setEnvironment] = useState<"sandbox" | "live" | null>(null);
  const [state, setState] = useState<"checking" | "ready" | "closed" | "unreachable">("checking");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setState("checking");
    void getEnvironment().then((status) => {
      if (!active) return;
      const next = checkoutEnvironmentForStatus(status);
      setEnvironment(next); setState(next ? "ready" : "closed");
    }).catch(() => { if (active) { setEnvironment(null); setState("unreachable"); } });
    return () => { active = false; };
  }, [getEnvironment, attempt]);
  return { environment, state, retry: () => setAttempt((a) => a + 1) };
}
/** True when the card form (Stripe's script and this site's key) could not be loaded, so the page can say so. */
export function usePaymentFormFailed(form: Promise<Stripe | null> | null): boolean {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setFailed(false);
    void form?.then((stripe) => { if (active && !stripe) setFailed(true); }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [form]);
  return failed;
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
