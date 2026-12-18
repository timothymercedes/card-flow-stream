import { createFileRoute, Link } from "@tanstack/react-router";
import { ShieldCheck, ShoppingBag, Store, Scale, LifeBuoy, CreditCard, Wallet, Gavel } from "lucide-react";
import { LegalAppealPolicy } from "@/components/LegalAppealPolicy";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { PageTitle } from "@/components/PageKit";
import { tx, useTxLanguage } from "@/lib/phase2Text";

export const Route = createFileRoute("/protection")({
  component: Protection,
  head: () => ({ meta: [
    { title: "Buyer & Seller Protection — PullBid Live" },
    { name: "description", content: "How PullBid Live protects buyers and sellers: disputes, refunds, shipping deadlines and appeals." },
    { property: "og:title", content: "Buyer & Seller Protection — PullBid Live" },
    { property: "og:description", content: "Disputes, refunds, shipping deadlines and appeals on PullBid Live, in plain words." },
    { property: "og:type", content: "article" },
    { name: "twitter:card", content: "summary" },
  ] }),
});

// This page states only protections that are in force today. BUYERS and SELLERS restate the published Important Notice;
// the other lists restate owner-approved rules the platform already applies. Approved protections that are not switched on
// yet are tracked in docs/development/protection-policy-register.md and are added here when each one goes live.
const BUYERS = [
  "If an item never arrives, is significantly not as described, or is damaged in transit, you can open a dispute in the app.",
  "Open a dispute within 7 days of delivery, or within 30 days of purchase if the order was never delivered.",
  "Add clear photos and tracking evidence. A dispute without evidence will be denied.",
  "Refunds go back to your original payment method, minus processing fees that cannot be recovered.",
  "An order still unshipped 72 hours after the seller's deadline is cancelled automatically and you are entitled to a full refund.",
  "Resolve problems through the in-app dispute process. Filing a chargeback instead is treated as payment abuse.",
];
const SELLERS = [
  "Ship every paid order within 3 business days of payment. Live show wins follow the same window.",
  "Describe condition accurately. Misrepresentation loses the dispute and can lead to suspension.",
  "Provide tracking on every shipment over the platform-defined threshold.",
  "Winning bids are binding, and bidders cannot retract a bid once placed.",
  "Mystery breaks, slabs marked \"as-is\" and digital items are final sale unless they were misrepresented.",
  "Shill bidding, collusion and off-platform deals are not allowed and lead to suspension.",
];

const PAYMENTS = [
  "A refund is shown as complete only after the payment processor confirms it, so you are never told a refund is done before it is.",
  "Refund, cancellation and dispute history stays on the order permanently for both sides.",
  "Sales tax collected on an order is held for the tax authorities. It is never part of a seller's earnings.",
  "There is no separate returns process at this time. A problem with an order is handled through a dispute.",
];
const WINNERS = [
  "Auction results and accepted offers are decided by PullBid Live's own systems, never by a buyer's or seller's device.",
  "A listing closes for the first valid winner. Later bids, offers and purchases on it are refused.",
  "In PB Store and PB Bazaar every item has a fixed price. There are no bids or offers there.",
];
const PAYOUTS = [
  "Sellers can withdraw 100% of their earnings from an order after it is delivered. There are no payout steps.",
  "A seller's share can be reduced for a time only for documented excessive refunds, disputes, late shipments or fraud indicators. The seller is told why, can appeal, and the full share returns automatically.",
  "For tracked orders, the seller's share is released 4 hours after the carrier confirms delivery.",
  "For untracked envelope orders, it is released when the buyer confirms receipt, or 14 days after mailing if no problem was reported.",
  "Nothing is released while an order has an active dispute, a fraud flag, a chargeback or a delivery investigation.",
  "A seller's first five delivered orders get extra screening. Only orders that look risky are held, never all new sellers by default.",
  "Sellers who broadcast a sale show from outside software must first confirm that the show page cannot record sale evidence for them.",
];

function Points({ items }: { items: string[] }) {
  return <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed">{items.map((t) => <li key={t}>{t}</li>)}</ul>;
}

function Protection() {
  useTxLanguage();
  return (
    <AppShell>
      <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-5">
        <header className="pb-hero p-4 sm:p-5">
          <PageTitle icon={ShieldCheck} tone="primary" title={<>Buyer &amp; Seller Protection</>} subtitle={<>{tx("What protects you when you buy and sell here, in plain words.")}</>} />
        </header>
        <div className="grid gap-4 md:grid-cols-2">
          <section aria-labelledby="for-buyers" className="pb-panel p-4 sm:p-5">
            <h2 id="for-buyers" className="flex items-center gap-2 text-base font-bold"><ShoppingBag className="h-4 w-4 text-primary" /> {tx("For buyers")}</h2>
            <Points items={BUYERS} />
          </section>
          <section aria-labelledby="for-sellers" className="pb-panel p-4 sm:p-5">
            <h2 id="for-sellers" className="flex items-center gap-2 text-base font-bold"><Store className="h-4 w-4 text-primary" /> {tx("For sellers")}</h2>
            <Points items={SELLERS} />
          </section>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <section aria-labelledby="payments" className="pb-panel p-4 sm:p-5">
            <h2 id="payments" className="flex items-center gap-2 text-base font-bold"><CreditCard className="h-4 w-4 text-primary" /> {tx("Payments and refunds")}</h2>
            <Points items={PAYMENTS} />
          </section>
          <section aria-labelledby="winners" className="pb-panel p-4 sm:p-5">
            <h2 id="winners" className="flex items-center gap-2 text-base font-bold"><Gavel className="h-4 w-4 text-primary" /> {tx("Fair results")}</h2>
            <Points items={WINNERS} />
          </section>
        </div>
        <section aria-labelledby="payouts" className="pb-panel p-4 sm:p-5">
          <h2 id="payouts" className="flex items-center gap-2 text-base font-bold"><Wallet className="h-4 w-4 text-primary" /> {tx("How and when sellers are paid")}</h2>
          <p className="mt-2 text-sm text-muted-foreground">{tx("Holding part of each sale until delivery is what lets a buyer be refunded when something goes wrong.")}</p>
          <Points items={PAYOUTS} />
        </section>
        <section aria-labelledby="disputes" className="pb-panel p-4 sm:p-5">
          <h2 id="disputes" className="flex items-center gap-2 text-base font-bold"><Scale className="h-4 w-4 text-primary" /> {tx("Disputes and appeals")}</h2>
          <div className="mt-3 text-sm leading-relaxed [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5"><LegalAppealPolicy /></div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button asChild size="sm"><Link to="/disputes">{tx("Open my disputes")}</Link></Button>
            <Button asChild size="sm" variant="outline"><Link to="/appeals">{tx("Appeals")}</Link></Button>
            <Button asChild size="sm" variant="outline"><Link to="/orders">{tx("My orders")}</Link></Button>
          </div>
        </section>
        <section aria-labelledby="full-terms" className="pb-panel p-4 sm:p-5">
          <h2 id="full-terms" className="flex items-center gap-2 text-base font-bold"><LifeBuoy className="h-4 w-4 text-primary" /> {tx("Full terms and help")}</h2>
          <p className="mt-2 text-sm text-muted-foreground">{tx("This page explains the protections in plain words. The documents below are the complete rules and apply if anything here differs.")}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline"><Link to="/legal/important-notice">{tx("Important Notice")}</Link></Button>
            <Button asChild size="sm" variant="outline"><Link to="/legal/buyer-terms">{tx("Buyer Terms")}</Link></Button>
            <Button asChild size="sm" variant="outline"><Link to="/legal/seller-agreement">{tx("Seller Agreement")}</Link></Button>
            <Button asChild size="sm" variant="outline"><Link to="/support">Help &amp; Support</Link></Button>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
