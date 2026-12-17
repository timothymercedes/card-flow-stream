import { createFileRoute, Link } from "@tanstack/react-router";
import { Award } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { PageHero } from "@/components/PageKit";
import { EcosystemDiagram } from "@/components/pricing/EcosystemDiagram";
import { PlatformComparison } from "@/components/pricing/PlatformComparison";
import { SellerEarningsCalculator } from "@/components/pricing/SellerEarningsCalculator";
import { SellerTierTable, TierStatusNote } from "@/components/pricing/SellerTierTable";
import { APPROVED_FEE_SCHEDULE as S, feePct, feeUsd } from "@/lib/approvedFeeSchedule";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { SELLER_TIERS, STANDARD_RATE_BPS, ratePct } from "@/lib/sellerTiers";

const TITLE = "Seller Tiers & Benefits — PullBid Live";
const DESCRIPTION = "Six universal seller tiers from 8% down to 3%, the new seller promotion, how monthly qualification works and an earnings calculator.";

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
  const top = SELLER_TIERS[SELLER_TIERS.length - 1]!, promo = { rate: feePct(S.firstTimeSeller.rate), days: S.firstTimeSeller.days, cap: feeUsd(S.firstTimeSeller.capCents) };
  const faq: [string, string][] = [
    [tx("Do I have to apply for a tier?"), tx("No. Your tier is worked out automatically from your eligible delivered sales each month.")],
    [tx("When does a new rate start?"), tx("On the first day of the next calendar month, Eastern Time, and it applies to every sale that month.")],
    [tx("Can my rate go up again?"), tx("Yes. Each month stands on its own, so a quieter month means a higher rate the month after. No rate is ever higher than the Standard {{rate}}.", { rate: ratePct(STANDARD_RATE_BPS) })],
    [tx("Do Marketplace and Live sales count together?"), tx("Yes. Sales from both are added together, in every eligible category.")],
    [tx("Why does a sale count only after delivery?"), tx("A sale counts in the month it is delivered, so cancelled and refunded orders never raise or lower your tier unfairly.")],
    [tx("Does the selling fee change on a sale I already made?"), tx("No. Every sale keeps the fee it was charged, and your tier history is kept permanently.")],
    [tx("Does my tier change how fast I am paid?"), tx("No. Payout timing and any holds follow their own rules and are not part of the selling fee tiers.")],
    [tx("Do I have to sell to use PullBid Live?"), tx("No. You can follow people, watch live shows, post and chat without buying or selling anything.")],
  ];
  return (
    <AppShell>
      <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:py-10">
        <PageHero icon={Award} tone="gold" eyebrow={tx("Buy & Sell")} title={tx("Seller Tiers & Benefits")} subtitle={tx("One simple table for every seller and every category. The more you deliver in a month, the lower your selling fee the next month.")}
          actions={<><Link to="/sell" className="inline-flex min-h-11 items-center rounded-lg bg-primary px-5 text-sm font-bold text-primary-foreground">{tx("Start selling")}</Link><a href="#calculator" className="inline-flex min-h-11 items-center rounded-lg border border-gold/60 px-5 text-sm font-bold text-gold">{tx("Earnings calculator")}</a></>} />
        <TierStatusNote />
        <section aria-label={tx("The six seller tiers")}><SellerTierTable /></section>

        <div className="grid gap-6 lg:grid-cols-2">
          <Block title={tx("How monthly qualification works")}>
            <Bullets items={[
              tx("Every seller starts at Standard, {{rate}}.", { rate: ratePct(STANDARD_RATE_BPS) }),
              tx("We add up your eligible delivered sales for the calendar month, Eastern Time."),
              tx("That total sets your selling fee for the whole following month, down to {{rate}} at {{tier}}.", { rate: ratePct(top.rateBps), tier: tx(top.name) }),
              tx("The same table applies to every eligible category, and Marketplace and Live sales are counted together."),
              tx("Each month is judged on its own, and your past tiers stay in your history."),
            ]} />
          </Block>
          <Block title={tx("New seller promotion")}>
            <p className="text-lg font-bold text-gold">{tx("{{rate}} selling fee for your first {{days}} days or {{cap}} in eligible delivered sales, whichever comes first.", promo)}</p>
            <Bullets items={[
              tx("A paid order holds its place toward the {{cap}} until it is delivered, so the promotional rate never applies to more than {{cap}}.", promo),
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
          <Block title={tx("Selling fees, card processing and payout holds are three separate things")}>
            <Bullets items={[
              tx("Selling fee: the percentage of the merchandise price in the table above. It never includes shipping or sales tax."),
              tx("Card processing: a separate line shown at checkout. Who pays it depends on the kind of purchase and payment and is shown before payment; it is not part of your tier."),
              tx("Payout timing and holds: when your earnings are released after delivery follows its own delivery-based rules. A selling fee tier never changes them."),
            ]} />
            <p><Link to="/info/$slug" params={{ slug: "seller-fees" }} className="font-semibold text-gold underline underline-offset-4">{tx("See the full Seller Fees schedule")}</Link></p>
          </Block>
        </div>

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
