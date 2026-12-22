import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BadgePercent, CalendarDays, CircleDollarSign, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { PageHero } from "@/components/PageKit";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { COMMISSION_BASE_RATE, COMMISSION_TIER_CENTS, COMMISSION_UPPER_RATE } from "@/lib/feePolicy";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { SELLER_TIERS_ACTIVE, STANDARD_RATE_BPS, ratePct } from "@/lib/sellerTiers";
import { promoFigures, promoOfferActive } from "@/lib/promoAnnouncement";
import { promoAnnouncementQuery } from "@/lib/promoAnnouncement.functions";

const TITLE = "Seller Launch Offer — PullBid Live";
const DESCRIPTION = "Who qualifies for the PullBid Live seller launch offer, how it is activated and its full terms.";

export const Route = createFileRoute("/promotions/seller-launch")({
  loader: ({ context }) => context.queryClient.ensureQueryData(promoAnnouncementQuery).then(() => null, () => null),
  head: () => ({ meta: [
    { title: TITLE },
    { name: "description", content: DESCRIPTION },
    { property: "og:title", content: TITLE },
    { property: "og:description", content: DESCRIPTION },
    { property: "og:type", content: "article" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: SellerLaunchOffer,
  errorComponent: () => <AppShell><p role="alert" className="mx-auto max-w-3xl px-4 py-10 text-sm text-destructive">This page could not be loaded. Please try again.</p></AppShell>,
  notFoundComponent: () => <AppShell><p className="mx-auto max-w-3xl px-4 py-10 text-sm text-muted-foreground">Page not found.</p></AppShell>,
});

function SellerLaunchOffer() {
  useTxLanguage();
  const { user } = useAuth();
  const { data } = useQuery(promoAnnouncementQuery);
  const active = promoOfferActive(data, Date.now());
  const f = promoFigures();
  const standard = {
    base: `${Math.round(COMMISSION_BASE_RATE * 100)}%`, upper: `${Math.round(COMMISSION_UPPER_RATE * 100)}%`,
    tier: `$${(COMMISSION_TIER_CENTS / 100).toLocaleString("en-US")}`,
  };
  const facts = [
    { icon: BadgePercent, label: tx("Commission"), value: f.rate },
    { icon: CalendarDays, label: tx("Length"), value: tx("At least {{days}} days", f) },
    { icon: CircleDollarSign, label: tx("Sales covered"), value: tx("Up to {{cap}}", f) },
  ];
  return (
    <AppShell>
      <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-4" data-accent="gold">
        <PageHero icon={BadgePercent} tone="gold" eyebrow={tx("Promotion terms")} title={tx("Seller launch offer")}
          subtitle={tx("A reduced commission for eligible new sellers. It is not automatic and not every account qualifies.")} />

        <p role="status" data-testid="promo-status" className={`pb-panel mt-4 p-4 text-sm font-semibold ${active ? "text-primary" : "text-muted-foreground"}`}>
          {active ? tx("This offer is available now to sellers who qualify.") : tx("This offer is not available right now. The terms below are shown for reference only.")}
        </p>

        <dl className="mt-4 grid gap-3 sm:grid-cols-3">
          {facts.map((x) => (
            <div key={x.label} className="pb-panel p-4">
              <dt className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-muted-foreground"><x.icon className="h-4 w-4 text-gold" aria-hidden="true" />{x.label}</dt>
              <dd className="mt-1 text-2xl font-black tracking-tight">{x.value}</dd>
            </div>
          ))}
        </dl>

        <section aria-labelledby="who" className="pb-panel mt-4 p-5">
          <h2 id="who" className="flex items-center gap-2 text-base font-bold"><ShieldCheck className="h-5 w-5 text-gold" aria-hidden="true" />{tx("Who qualifies")}</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed">
            <li>{tx("You must be an approved seller with verified identity and completed payout setup, and you must not have made a sale on PullBid Live before.")}</li>
            <li>{tx("The offer is given once per verified seller, meaning once per person or business, not once per account. Opening another account, or changing your email or phone number, does not give it again.")}</li>
            <li>{tx("Signing up does not start the offer. PullBid Live approves each promotional enrollment, and the offer period starts with your first paid sale after that approval.")}</li>
          </ul>
        </section>

        <section aria-labelledby="terms" className="pb-panel mt-4 p-5">
          <h2 id="terms" className="text-base font-bold">{tx("Full terms")}</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed">
            <li>{tx("Seller commission is {{rate}} starting with your first paid sale after PullBid Live approves your promotional enrollment, for at least {{days}} calendar days counted from that sale's payment.", f)}</li>
            <li>{tx("If you have fewer than {{sales}} completed sales when the {{days}} days end, the offer continues until you have {{sales}} completed sales. A completed sale is an eligible successful payment; delivery is not required. Refunded, cancelled or disputed sales do not count.", f)}</li>
            <li>{tx("The {{cap}} limit is absolute: once it is reached the offer ends, even inside the {{days}} days or during an extension.", f)}</li>
            <li>{tx("It applies to at most {{cap}} of eligible merchandise sales. A sale that passes {{cap}} is charged {{rate}} on the part inside the limit and standard commission on the rest.", f)}</li>
            <li>{SELLER_TIERS_ACTIVE ? tx("When the offer ends, your regular selling fee applies automatically: {{start}} to begin with, and lower as your delivered sales reach the seller tiers.", { start: ratePct(STANDARD_RATE_BPS) }) : tx("When the offer ends, standard commission applies automatically: {{base}} on the first {{tier}} you sell in a week and {{upper}} above that.", standard)}</li>
            {SELLER_TIERS_ACTIVE && <li>{tx("When a seller tier already gives you a rate as low as this offer, the lower rate is charged and the offer is kept for sales it helps.")}</li>}
            <li>{tx("If this offer changes, a seller who is already enrolled keeps the rate they were given.")}</li>
            <li>{tx("Sales to yourself or to an account linked to you, and sales removed after a fraud review, never get {{rate}} and never count as completed sales. PullBid Live may withdraw the offer where it was obtained through duplicate accounts or artificial transactions.", f)}</li>
            <li>{tx("A sale gets {{rate}} only when its payment succeeds while the offer is open. Opening checkout only holds part of the {{cap}}; it counts as used once the payment succeeds.", f)}</li>
            <li>{tx("It covers Marketplace (including accepted Vault offers), Live Auction and Local Pickup merchandise. PB Store, PB Bazaar, PB Trade, shipping, taxes and tips are not included.")}</li>
            <li>{tx("The {{cap}} limit counts delivered sales. A paid sale holds its place toward the limit until it is delivered, so {{rate}} never applies to more than {{cap}}.", f)}</li>
            <li>{tx("Refunded, cancelled and returned sales do not count toward the {{cap}} limit.", f)}</li>
            <li>{tx("Only seller commission changes. Card processing, buyer fees, shipping, taxes and payout timing stay the same.")}</li>
          </ul>
          <p className="mt-4 text-xs text-muted-foreground">
            {tx("These terms add to the Seller Agreement and do not replace it.")}{" "}
            <Link to="/legal/seller-agreement" className="font-semibold text-primary underline underline-offset-2">{tx("Read the Seller Agreement")}</Link>
          </p>
        </section>

        <div className="mt-5 flex flex-wrap gap-2">
          {user
            ? <Button asChild><Link to="/sell" data-testid="promo-start">{tx("Start seller verification")}</Link></Button>
            : <Button asChild><Link to="/auth" search={{ mode: "signup", returnTo: "/sell" }} data-testid="promo-start">{tx("Sign Up")}</Link></Button>}
          <Button asChild variant="outline"><Link to="/support">{tx("Ask a question")}</Link></Button>
        </div>
      </div>
    </AppShell>
  );
}
