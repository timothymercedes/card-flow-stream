import { AppShell } from "@/components/AppShell";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getCheckoutConfirmation } from "@/lib/checkoutConfirmation.functions";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { checkoutConfirmationKey, currentCheckoutMessage, paymentEnvironment } from "@/lib/paymentConfirmation";
import { BadgeCheck as HeroIcon } from "lucide-react";
import { PageTitle } from "@/components/PageKit";
import { memberErrorText, tx, useTxLanguage } from "@/lib/phase2Text";

export const Route = createFileRoute("/checkout/return")({
  validateSearch: (search: Record<string, unknown>) => ({ session_id: typeof search.session_id === "string" ? search.session_id : undefined, test: search.test === true || search.test === "true" }),
  head: () => ({ meta: [
    { title: "Payment confirmation — PullBid Live" },
    { name: "description", content: "Check the verified status of your PullBid Live payment." },
    { property: "og:title", content: "Payment confirmation — PullBid Live" },
    { property: "og:description", content: "Your secure PullBid Live payment confirmation." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Confirmation,
});

function Confirmation() {
  useTxLanguage();
  const { session_id, test } = Route.useSearch();
  const { user, loading } = useAuth();
  const confirm = useServerFn(getCheckoutConfirmation);
  const key = checkoutConfirmationKey(user?.id ?? null, session_id, test);
  const [resultMessage, setResultMessage] = useState<{ key: string; message: string } | null>(null);
  useEffect(() => {
    if (!user || !session_id) return;
    let cancelled = false;
    void (async () => {
      try {
        const result = await confirm({ data: { sessionId: session_id, environment: test ? "sandbox" : paymentEnvironment(import.meta.env.VITE_PAYMENTS_CLIENT_TOKEN) } });
        if (!cancelled) setResultMessage({ key, message: "error" in result ? result.error ?? "Unable to check payment" : result.status === "paid" ? (result.test ? "Test payment confirmed — no real money charged" : "Payment confirmed") : "Payment pending — check your orders shortly" });
      } catch { if (!cancelled) setResultMessage({ key, message: "Unable to check payment" }); }
    })();
    return () => { cancelled = true; };
  }, [user, session_id, test, confirm, key]);
  return <AppShell><main className="mx-auto max-w-lg px-6 py-16 space-y-6">
    <div className="pb-hero p-4 sm:p-5"><PageTitle icon={HeroIcon} tone="primary" title={<>{tx("Payment confirmation")}</>} /></div>
    <p role="status" className="text-muted-foreground">{!session_id ? tx("No payment information found.") : loading ? tx("Checking your account…") : !user ? tx("Sign in to verify your payment.") : memberErrorText(currentCheckoutMessage(resultMessage, key), "Unable to check payment")}</p>
    {user ? <Button asChild><Link to="/orders">{tx("View orders")}</Link></Button> : <Button asChild><Link to="/auth" search={{ returnTo: `/checkout/return${session_id ? `?session_id=${encodeURIComponent(session_id)}&test=${test}` : ""}` }}>{tx("Sign in")}</Link></Button>}
  </main></AppShell>;
}