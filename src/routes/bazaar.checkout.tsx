import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { checkoutStripeJs, usePaymentFormFailed } from "@/lib/checkoutStripeJs";
import { PaymentFormProblem } from "@/components/PaymentFormProblem";
import { useBazaarCheckoutStatus } from "@/hooks/useBazaarCheckoutStatus";
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js";
import { ArrowLeft, Loader2, Lock } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/useAuth";
import { useBazaarCart } from "@/hooks/useBazaarCart";
import { loadCheckoutProducts } from "@/lib/bazaarProductLoader";
import { startBazaarCheckout } from "@/lib/bazaarCheckout.functions";
import { variantLabel } from "@/lib/bazaarShopping";
import { formatCents } from "@/lib/bazaar";
import { shippingAddressProblems, type AddressField, type CheckoutLine, type ShippingAddress } from "@/lib/bazaarCheckout";
import { Lock as HeroIcon } from "lucide-react";
import { PageTitle } from "@/components/PageKit";
import { memberErrorText, tx, useTxLanguage } from "@/lib/phase2Text";

// The server says which payment account this address uses and whether checkout may start: the published site takes
// real payments only, once the Owner has opened them; until then this page says checkout isn't open and loads no
// payment form. Test wording and the test form exist only on private addresses.
const PENDING_CART_ORDER_KEY = "pbl-bazaar-pending-cart-order";

type Search = { product?: string; variant?: string; qty?: number; from?: "cart" };
const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined);

export const Route = createFileRoute("/bazaar/checkout")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    product: uuid(s.product), variant: uuid(s.variant),
    qty: Number.isInteger(Number(s.qty)) && Number(s.qty) > 0 ? Math.min(50, Number(s.qty)) : undefined,
    from: s.from === "cart" ? "cart" : undefined,
  }),
  head: () => ({ meta: [{ title: "Checkout — PB Bazaar" }, { name: "description", content: "Secure fixed-price checkout for PB Bazaar products." }, { property: "og:title", content: "PB Bazaar Checkout" }, { property: "og:description", content: "Review your items, shipping address, tax and pay securely." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
  component: CheckoutPage,
});

function CheckoutPage() {
  useTxLanguage();
  const search = Route.useSearch();
  const { user, loading } = useAuth();
  const cart = useBazaarCart();
  // Buy Now reads only the URL; it never reads or changes the saved cart.
  const buyNow = !!(search.product && search.variant);
  const source = buyNow ? "buy_now" : "cart";
  const lines: { productId: string; variantId: string; quantity: number }[] = buyNow
    ? [{ productId: search.product!, variantId: search.variant!, quantity: search.qty ?? 1 }]
    : search.from === "cart" ? cart.items.map((i) => ({ productId: i.productId, variantId: i.variantId, quantity: i.quantity })) : [];
  const ready = buyNow || cart.ready;
  const status = useBazaarCheckoutStatus();
  const environment = status?.environment ?? null;
  return <AppShell><div className="mx-auto max-w-3xl space-y-6 px-3 py-5 sm:px-5">
    <Button asChild variant="ghost" size="sm"><Link to={buyNow ? "/bazaar/products/$id" : "/bazaar/cart"} params={{ id: search.product ?? "" }}><ArrowLeft />{tx("Back")}</Link></Button>
    <div className="pb-hero p-4 sm:p-5"><PageTitle icon={HeroIcon} tone="gold" title={<>Checkout</>} subtitle={<>{tx("PB Bazaar retail order")}</>} /></div>
    {environment === "sandbox" && <p role="status" className="border-b border-border pb-3 text-sm text-muted-foreground">{tx("Test mode — use card 4242 4242 4242 4242. No real money is charged.")}</p>}
    {status && !status.open ? <section role="status" className="space-y-3 border-t border-border pt-5"><h2 className="font-semibold">{tx("PB Bazaar checkout isn't open yet")}</h2><p className="text-muted-foreground">{tx("You can browse and save items to your cart. Nothing can be charged here until checkout opens.")}</p><Button asChild><Link to="/bazaar">{tx("Browse PB Bazaar")}</Link></Button></section>
      : loading || !ready || !status || !environment ? <p>{tx("Loading…")}</p>
      : !user ? <section className="space-y-3 border-t border-border pt-5"><p>{tx("Sign in to check out. Your cart stays saved.")}</p><Button asChild><Link to="/auth" search={{ returnTo: "/bazaar/checkout" }}>{tx("Sign in")}</Link></Button></section>
      : !lines.length ? <section className="space-y-3 border-t border-border pt-5"><p className="text-muted-foreground">{tx("Nothing to check out.")}</p><Button asChild><Link to="/bazaar">{tx("Browse PB Bazaar")}</Link></Button></section>
      : <CheckoutForm source={source} lines={lines} email={user.email ?? ""} environment={environment} />}
  </div></AppShell>;
}

function CheckoutForm({ source, lines, email, environment }: { source: "buy_now" | "cart"; lines: { productId: string; variantId: string; quantity: number }[]; email: string; environment: "sandbox" | "live" }) {
  useTxLanguage();
  const ids = [...new Set(lines.map((l) => l.productId))].sort();
  const products = useQuery({ queryKey: ["bazaar-checkout-products", ids], queryFn: () => loadCheckoutProducts(ids, true) });
  const start = useServerFn(startBazaarCheckout);
  const [address, setAddress] = useState<ShippingAddress>({ name: "", line1: "", line2: "", city: "", state: "", postalCode: "", country: "US", phone: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; vars?: Record<string, string | number> }>();
  // What still needs fixing in each address box; shown beside the box after the first attempt to continue.
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<AddressField, string>>>({});
  const [secret, setSecret] = useState<string>();
  const [formAttempt, setFormAttempt] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stripePromise = useMemo(() => checkoutStripeJs(environment).catch(() => null), [environment, formAttempt]);
  const formFailed = usePaymentFormFailed(stripePromise);
  const rows = useMemo(() => lines.map((l) => {
    const p = products.data?.find((x) => x.id === l.productId);
    return { ...l, product: p, variant: p?.bazaar_product_variants.find((v) => v.id === l.variantId) };
  }), [lines, products.data]);
  const subtotal = rows.reduce((n, r) => n + (r.variant ? r.variant.price_cents * r.quantity : 0), 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError(undefined);
    const problems = shippingAddressProblems(address);
    setFieldErrors(Object.fromEntries(problems.map((p) => [p.field, p.message])));
    const first = problems[0];
    if (first) { document.getElementById(`addr-${first.field}`)?.focus(); return; }
    setBusy(true);
    try {
      const items: CheckoutLine[] = lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity }));
      const result = await start({ data: { source, items, address: { ...address, line2: address.line2 || undefined, phone: address.phone || undefined }, environment } });
      if ("error" in result) { setError({ message: result.error, ...(result.vars ? { vars: result.vars } : {}) }); return; }
      if (source === "cart") sessionStorage.setItem(PENDING_CART_ORDER_KEY, JSON.stringify({ orderId: result.orderId, lines: items }));
      setSecret(result.clientSecret);
    } catch (err) { setError({ message: err instanceof Error ? err.message : "Checkout couldn't start." }); }
    finally { setBusy(false); }
  };

  if (secret) return <section aria-label={tx("Payment")} className="space-y-3"><p className="text-sm text-muted-foreground">{tx("Your items are held for about 30 minutes while you pay.")}</p>{formFailed ? <PaymentFormProblem onRetry={() => setFormAttempt((a) => a + 1)} /> : <EmbeddedCheckoutProvider key={`${secret}:${formAttempt}`} stripe={stripePromise} options={{ clientSecret: secret }}><EmbeddedCheckout /></EmbeddedCheckoutProvider>}</section>;

  const field = (k: keyof ShippingAddress, label: string, props: React.ComponentProps<typeof Input> = {}) => <div className="space-y-1"><Label htmlFor={`addr-${k}`}>{tx(label)}</Label><Input id={`addr-${k}`} value={(address[k] as string) ?? ""} aria-invalid={fieldErrors[k as AddressField] ? true : undefined} aria-describedby={fieldErrors[k as AddressField] ? `addr-${k}-error` : undefined}
    onChange={(e) => { const next = { ...address, [k]: e.target.value }; setAddress(next); if (fieldErrors[k as AddressField]) setFieldErrors(Object.fromEntries(shippingAddressProblems(next).filter((p) => p.field in fieldErrors).map((p) => [p.field, p.message]))); }} {...props} />
    {fieldErrors[k as AddressField] && <p id={`addr-${k}-error`} role="alert" className="text-sm text-destructive">{tx(fieldErrors[k as AddressField]!)}</p>}</div>;
  return <form onSubmit={submit} noValidate className="space-y-6">
    <section className="space-y-3 border-t border-border pt-4"><h2 className="font-semibold">{tx(source === "buy_now" ? "Buy Now" : "Items from your cart")}</h2>
      {products.isLoading ? <p>{tx("Checking items…")}</p> : <ul className="divide-y divide-border">{rows.map((r) => <li key={r.variantId} className="flex justify-between gap-3 py-3"><div className="min-w-0"><p className="break-words font-medium">{r.product?.title ?? tx("Unavailable item")}</p><p className="text-xs text-muted-foreground">{r.variant ? variantLabel(r.variant.options) : tx("This option is unavailable")} · {tx("Qty")} {r.quantity}</p></div><p className="shrink-0 font-semibold">{r.variant ? formatCents(r.variant.price_cents * r.quantity) : "—"}</p></li>)}</ul>}
      <div className="flex justify-between"><span>{tx("Items subtotal")}</span><strong>{formatCents(subtotal)}</strong></div>
      <p className="text-sm text-muted-foreground">{tx("Shipping for some items is calculated for your address and shown, with sales tax, on the next step before you pay. Prices and stock are rechecked before payment.")}</p>
    </section>
    <section className="space-y-3 border-t border-border pt-4"><h2 className="font-semibold">{tx("Shipping address (US only)")}</h2>
      <p className="text-sm text-muted-foreground">{tx("Receipt goes to")} {email || tx("your account email")}.</p>
      {field("name", "Full name", { required: true, autoComplete: "name" })}
      {field("line1", "Street address", { required: true, autoComplete: "address-line1" })}
      {field("line2", "Apartment, suite (optional)", { autoComplete: "address-line2" })}
      <div className="grid gap-3 sm:grid-cols-3">{field("city", "City", { required: true, autoComplete: "address-level2" })}{field("state", "State (e.g. CA)", { required: true, maxLength: 2, autoComplete: "address-level1" })}{field("postalCode", "ZIP code", { required: true, inputMode: "numeric", maxLength: 10, autoComplete: "postal-code" })}</div>
      {field("phone", "Phone (optional)", { type: "tel", autoComplete: "tel" })}
    </section>
    {Object.keys(fieldErrors).length > 0 && <p role="alert" className="text-sm text-destructive">{tx("Fix the highlighted boxes to continue.")}</p>}
    {error && <p role="alert" data-testid="checkout-error" className="text-sm text-destructive">{memberErrorText(error.message, "Checkout couldn't start.", error.vars)}</p>}
    <Button type="submit" size="lg" className="w-full" disabled={busy || products.isLoading || rows.some((r) => !r.variant)}>{busy ? <><Loader2 className="animate-spin" />{tx("Checking stock, price and tax…")}</> : tx("Continue to payment")}</Button>
  </form>;
}
