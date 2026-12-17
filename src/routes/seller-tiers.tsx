import { createFileRoute, Link } from "@tanstack/react-router";
import { Award } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { PageHero } from "@/components/PageKit";
import { EcosystemDiagram } from "@/components/pricing/EcosystemDiagram";
import { PlatformComparison } from "@/components/pricing/PlatformComparison";
import { SellerEarningsCalculator } from "@/components/pricing/SellerEarningsCalculator";
import { SellerTierTable, TierStatusNote } from "@/components/pricing/SellerTierTable";
import { TIER_PROMOTION, feePct, feeUsd } from "@/lib/approvedFeeSchedule";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { LOWEST_TIER, PROTECTION_DAYS, SELLER_TIERS, STANDARD_RATE_BPS, TIER_WINDOW_DAYS, ratePct } from "@/lib/sellerTiers";

const TITLE = "Seller Tiers & Benefits — PullBid Live";
const DESCRIPTION = "Seven universal seller tiers from 8% down to 3%, rolling 30-day qualification with 30-day selling rate protection, the new seller promotion and an earnings calculator.";

// Public page (no sign-in): the seller tiers, how they are earned, and how selling fees differ from processing and payout holds.
export const Route = createFileRoute("/seller-tiers")({
  component: SellerTiersPage,
  head: () => ({ meta: [{ title: TITLE }, { name: "description", content: DESCRIPTION }, { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="pb-panel p-4 sm:p-6"><h2 className="text-xl font-black tracking-tight">{title}</h2><div className="mt-3 space-y-3 text-sm leading-relaxed text-foreground/90 sm:text-base">{children}</div></section>;
}
const Bullets = ({ items }: { items: string[] }) => <ul className="list-disc space-y-1.5 pl-5 marker:text-gold">{items.map((i) => <li key={i}>{i}</li>)}</ul>;

function SellerTiersPage() {
  useTxLanguage();
  const top = LOWEST_TIER, bronze = SELLER_TIERS[1]!, promo = { rate: feePct(TIER_PROMOTION.rate), days: TIER_PROMOTION.days, cap: feeUsd(TIER_PROMOTION.capCents) };
  const v = { days: PROTECTION_DAYS, window: TIER_WINDOW_DAYS };
  const faq: [string, string][] = [
    [tx("Do I have to apply for a tier?"), tx("No. Every tier, including {{tier}}, is unlocked automatically the moment your eligible delivered sales reach it. There is no invitation and no approval.", { tier: tx(top.name) })],
    [tx("When does a new rate start?"), tx("A lower rate starts the moment you reach its threshold and applies to the sales you make after that.")],
    [tx("What is selling rate protection?"), tx("Each tier you reach keeps its rate for {{days}} days. Older sales leaving your {{window}}-day balance during that time do not raise your selling fee.", v)],
    [tx("What happens when my protection ends?"), tx("We look at your eligible delivered sales of the last {{window}} days. If you still qualify, protection renews for another {{days}} days. If not, you move to the tier your sales earn. No rate is ever higher than the Standard {{rate}}.", { ...v, rate: ratePct(STANDARD_RATE_BPS) })],
    [tx("Can I move up while my rate is protected?"), tx("Yes. Reaching a higher tier takes effect at once and starts a new {{days}} days of protection.", v)],
    [tx("Does a small sale restart my protection?"), tx("No. Only reaching a higher tier, or renewing at a review, starts a new protection period.")],
    [tx("Do Marketplace and Live sales count together?"), tx("Yes. Sales from both are added together, in every eligible category.")],
    [tx("Why does a sale count only after delivery?"), tx("A sale counts for {{window}} days from its confirmed delivery, so cancelled and refunded orders never raise or lower your tier unfairly.", v)],
    [tx("Does the selling fee change on a sale I already made?"), tx("No. Every sale keeps the fee it was charged, and your tier history is kept permanently.")],
    [tx("Does my tier change how fast I am paid?"), tx("No. Payout timing and any holds follow their own rules and are not part of the selling fee tiers.")],
    [tx("Do I have to sell to use PullBid Live?"), tx("No. You can follow people, watch live shows, post and chat without buying or selling anything.")],
  ];
  return (
    <AppShell>
      <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:py-10">
        <PageHero icon={Award} tone="gold" eyebrow={tx("Buy & Sell")} title={tx("Seller Tiers & Benefits")} subtitle={tx("One simple table for every seller and every category. Reach a tier and your lower selling fee starts at once, protected for {{days}} days.", v)}
          actions={<><Link to="/sell" className="inline-flex min-h-11 items-center rounded-lg bg-primary px-5 text-sm font-bold text-primary-foreground">{tx("Start selling")}</Link><a href="#calculator" className="inline-flex min-h-11 items-center rounded-lg border border-gold/60 px-5 text-sm font-bold text-gold">{tx("Earnings calculator")}</a></>} />
        <TierStatusNote />
        <section aria-label={tx("The seven seller tiers")}><SellerTierTable /></section>

        <div className="grid gap-6 lg:grid-cols-2">
          <Block title={tx("How qualification works")}>
            <Bullets items={[
              tx("Every seller starts at Standard, {{rate}}.", { rate: ratePct(STANDARD_RATE_BPS) }),
              tx("Each eligible delivered sale counts toward your tier for {{window}} days from its confirmed delivery, then leaves your balance.", v),
              tx("The moment your balance reaches a threshold you move up automatically, from {{first}} at {{amount}} down to {{rate}} at {{tier}}.", { first: tx(bronze.name), amount: feeUsd(bronze.minCents), rate: ratePct(top.rateBps), tier: tx(top.name) }),
              tx("The same table applies to every eligible category, and Marketplace and Live sales are counted together."),
              tx("A new rate applies to the sales you make after it. Past sales keep the fee they were charged, and your history is kept."),
            ]} />
          </Block>
          <Block title={tx("Selling rate protection")}>
            <Bullets items={[
              tx("Each tier you reach is protected for {{days}} days.", v),
              tx("Older sales leaving your balance during those {{days}} days do not raise your selling fee.", v),
              tx("You can still move up while protected, and a higher tier starts a new {{days}} days.", v),
              tx("When protection ends we reassess your last {{window}} days of eligible delivered sales: still qualifying renews it for another {{days}} days, otherwise you move to the tier your sales earn.", v),
              tx("A small sale does not restart the period, and a tier reached through fraudulent transactions is not protected."),
            ]} />
          </Block>
          <Block title={tx("New seller promotion")}>
            <p className="text-lg font-bold text-gold">{tx("{{rate}} selling fee for your first {{days}} days or {{cap}} in eligible delivered sales, whichever comes first.", promo)}</p>
            <Bullets items={[
              tx("A paid order holds its place toward the {{cap}} until it is delivered, so the promotional rate never applies to more than {{cap}}.", promo),
              tx("Promotional sales also count toward your regular tier."),
              tx("If your own tier rate is lower than the promotional rate, you pay the lower one."),
              tx("When the promotion ends, your regular tier rate applies automatically."),
              tx("One promotion per verified person or business, for new sellers our team has enrolled."),
            ]} />
          </Block>
          <Block title={tx("Eligible and excluded sales")}>
            <p className="font-semibold">{tx("Counts toward your tier")}</p>
            <Bullets items={[tx("The merchandise price of Marketplace and Live sales that were paid and delivered.")]} />
            <p className="font-semibold">{tx("Does not count")}</p>
            <Bullets items={[tx("Shipping charges and sales tax."), tx("Cancelled orders and refunded amounts."), tx("Orders with an open dispute, and fraudulent transactions."), tx("Giveaways."), tx("PB Store and PB Bazaar, which are PullBid Live's own stores.")]} />
          </Block>
        </div>

        <Block title={tx("Selling fees, card processing and payout holds are three separate things")}>
          <Bullets items={[
            tx("Selling fee: the percentage of the merchandise price in the table above. It never includes shipping or sales tax."),
            tx("Card processing: a separate line shown at checkout. Who pays it depends on the kind of purchase and payment and is shown before payment; it is not part of your tier."),
            tx("Payout timing and holds: when your earnings are released after delivery follows its own delivery-based rules. A selling fee tier never changes them."),
          ]} />
          <p><Link to="/info/$slug" params={{ slug: "seller-fees" }} className="font-semibold text-gold underline underline-offset-4">{tx("See the full Seller Fees schedule")}</Link></p>
        </Block>

        <div id="calculator" className="scroll-mt-24"><SellerEarningsCalculator /></div>
        <PlatformComparison />
        <EcosystemDiagram />

        <div className="grid gap-6 lg:grid-cols-2">
          <Block title={tx("Personalized seller agreements")}>
            <p>{tx("PullBid Live may invite a seller to a personalized agreement with its own selling rate. These agreements are by invitation only, are approved by the Owner, have a start and end, and are recorded. There is no application.")}</p>
          </Block>
          <Block title={tx("Frequently asked questions")}>
            <dl className="space-y-3">{faq.map(([q, a]) => <div key={q}><dt className="font-semibold">{q}</dt><dd className="text-muted-foreground">{a}</dd></div>)}</dl>
          </Block>
        </div>
      </div>
    </AppShell>
  );
}
