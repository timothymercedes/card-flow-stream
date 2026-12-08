import { createFileRoute, Link } from "@tanstack/react-router";
import { ShieldCheck, ShoppingBag, Store, Scale, LifeBuoy } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { PageTitle } from "@/components/PageKit";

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

// Every statement below restates the published Important Notice; that notice and the agreements stay the governing text.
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

function Points({ items }: { items: string[] }) {
  return <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed">{items.map((t) => <li key={t}>{t}</li>)}</ul>;
}

function Protection() {
  return (
    <AppShell>
      <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-5">
        <header className="pb-hero p-4 sm:p-5">
          <PageTitle icon={ShieldCheck} tone="primary" title={<>Buyer &amp; Seller Protection</>} subtitle={<>How problems with an order are handled, in plain words.</>} />
        </header>
        <div className="grid gap-4 md:grid-cols-2">
          <section aria-labelledby="for-buyers" className="pb-panel p-4 sm:p-5">
            <h2 id="for-buyers" className="flex items-center gap-2 text-base font-bold"><ShoppingBag className="h-4 w-4 text-primary" /> For buyers</h2>
            <Points items={BUYERS} />
          </section>
          <section aria-labelledby="for-sellers" className="pb-panel p-4 sm:p-5">
            <h2 id="for-sellers" className="flex items-center gap-2 text-base font-bold"><Store className="h-4 w-4 text-primary" /> For sellers</h2>
            <Points items={SELLERS} />
          </section>
        </div>
        <section aria-labelledby="disputes" className="pb-panel p-4 sm:p-5">
          <h2 id="disputes" className="flex items-center gap-2 text-base font-bold"><Scale className="h-4 w-4 text-primary" /> Disputes and appeals</h2>
          <p className="mt-2 text-sm leading-relaxed">A dispute decision can be appealed. The appeal steps and time limits are set out in the Important Notice; the Appeal 3 decision is final.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button asChild size="sm"><Link to="/disputes">Open my disputes</Link></Button>
            <Button asChild size="sm" variant="outline"><Link to="/appeals">Appeals</Link></Button>
            <Button asChild size="sm" variant="outline"><Link to="/orders">My orders</Link></Button>
          </div>
        </section>
        <section aria-labelledby="full-terms" className="pb-panel p-4 sm:p-5">
          <h2 id="full-terms" className="flex items-center gap-2 text-base font-bold"><LifeBuoy className="h-4 w-4 text-primary" /> Full terms and help</h2>
          <p className="mt-2 text-sm text-muted-foreground">This page is a summary. The documents below are the complete rules and apply if anything here differs.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline"><Link to="/legal/important-notice">Important Notice</Link></Button>
            <Button asChild size="sm" variant="outline"><Link to="/legal/buyer-terms">Buyer Terms</Link></Button>
            <Button asChild size="sm" variant="outline"><Link to="/legal/seller-agreement">Seller Agreement</Link></Button>
            <Button asChild size="sm" variant="outline"><Link to="/support">Help &amp; Support</Link></Button>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
