import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js";
import { checkoutStripeJs, useCheckoutEnvironment } from "@/lib/checkoutStripeJs";
import { createSafeCheckoutTest } from "@/lib/checkoutConfirmation.functions";
import { Button } from "@/components/ui/button";
import { FlaskConical as HeroIcon } from "lucide-react";
import { PageTitle } from "@/components/PageKit";

export const Route = createFileRoute("/admin/checkout-test")({
  head: () => ({ meta: [
    { title: "Checkout test — PullBid Live Admin" }, { name: "description", content: "Safely verify PullBid checkout in Stripe sandbox." },
    { property: "og:title", content: "Checkout test — PullBid Live Admin" }, { property: "og:description", content: "Admin-only sandbox payment verification." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }), component: CheckoutTest,
});
function CheckoutTest() {
  const create = useServerFn(createSafeCheckoutTest);
  const [secret, setSecret] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  // Loaded after the page is on screen: a value that differs between the server's page and the browser left the button switched off.
  const [stripe, setStripe] = useState<ReturnType<typeof checkoutStripeJs> | null>(null);
  const environment = useCheckoutEnvironment();
  useEffect(() => { if (environment === "sandbox") setStripe(checkoutStripeJs("sandbox").catch(() => null) as ReturnType<typeof checkoutStripeJs>); }, [environment]);
  if (environment === "live") return <main className="mx-auto max-w-3xl px-6 py-10 space-y-6"><div className="pb-hero p-4 sm:p-5"><PageTitle icon={HeroIcon} tone="highlight" title={<>Checkout test</>} subtitle={<>Test checkouts run only in the private test environment. The live site takes real payments only.</>} /></div></main>;
  return <main className="mx-auto max-w-3xl px-6 py-10 space-y-6">
    <div className="pb-hero p-4 sm:p-5"><PageTitle icon={HeroIcon} tone="highlight" title={<>Checkout test</>} subtitle={<>Test mode only. No real money is charged and no orders are changed.</>} /></div>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {!secret ? <Button disabled={busy || !stripe} onClick={async () => {
      setBusy(true); setError(undefined);
      try {
        const result = await create({ data: { returnUrl: `${window.location.origin}/checkout/return?test=true&session_id={CHECKOUT_SESSION_ID}` } });
        if ("error" in result) throw new Error(result.error);
        if (!result.clientSecret) throw new Error("Stripe did not return a checkout.");
        setSecret(result.clientSecret);
      } catch (e) { setError(e instanceof Error ? e.message : "Checkout unavailable"); }
      finally { setBusy(false); }
    }}>Start $1 test checkout</Button> : <EmbeddedCheckoutProvider stripe={stripe} options={{ clientSecret: secret }}><EmbeddedCheckout /></EmbeddedCheckoutProvider>}
  </main>;
}