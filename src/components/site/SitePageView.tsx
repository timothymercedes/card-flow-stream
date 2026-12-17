import { Link } from "@tanstack/react-router";
import { Mail } from "lucide-react";
import { tx } from "@/lib/phase2Text";
import { APPROVED_FEE_SCHEDULE as S, TIER_PROMOTION, feePct, feeUsd } from "@/lib/approvedFeeSchedule";
import { CookieDetails } from "./CookieDetails";
import { SellerEarningsCalculator } from "@/components/pricing/SellerEarningsCalculator";
import { SellerTierTable, TierStatusNote } from "@/components/pricing/SellerTierTable";
import { LOWEST_TIER, PROTECTION_DAYS, SELLER_TIERS_ACTIVE, STANDARD_RATE_BPS, ratePct } from "@/lib/sellerTiers";
import { PAGE_ACTIONS, pageBlocks, type SiteContent } from "@/lib/siteContent";


/** The seller fee schedule, read from the same rules checkout uses, so this page can never show a rate that is not charged. */
function SellerFeeSchedule() {
  const rows: [string, string][] = [
    // The weekly rule is what is charged until the seller tiers are activated; afterwards the tiers replace both lines.
    ...(SELLER_TIERS_ACTIVE ? [[tx("Selling fee — Marketplace and Live Auction sales"), tx("Set by your eligible delivered sales of the last 30 days, from {{start}} down to {{low}}. A tier you reach keeps its rate for {{days}} days. See the seller tiers below.", { start: ratePct(STANDARD_RATE_BPS), low: ratePct(LOWEST_TIER.rateBps), days: PROTECTION_DAYS })] as [string, string]] : [
      [tx("Seller commission — Marketplace and Live Auction sales"), tx("{{base}} on your first {{tier}} of eligible sales each week, {{upper}} on sales above that. Weeks run Monday to Sunday, Eastern Time. There is no monthly threshold.", { base: feePct(S.commission.baseRate), tier: feeUsd(S.commission.weeklyTierCents), upper: feePct(S.commission.upperRate) })] as [string, string],
      [tx("VIP review"), tx("Weeks with {{amount}} or more in verified delivered sales are reviewed by our team; when approved, that week's commission is credited back to a flat {{base}}.", { amount: feeUsd(S.vipReview.weeklyDeliveredCents), base: feePct(S.vipReview.approvedRate) })] as [string, string],
    ]),
    [tx("First-time seller promotion"), tx("{{rate}} commission for your first {{days}} days or until {{cap}} in delivered sales, whichever comes first. A paid sale holds its place toward that limit until it is delivered. After that your regular selling fee applies automatically. One per verified person or business, for sellers our team has enrolled.", { rate: feePct(S.firstTimeSeller.rate), days: S.firstTimeSeller.days, cap: feeUsd(S.firstTimeSeller.capCents) })],
    [tx("Buyer platform fee"), tx("None on Marketplace purchases and none on Live Auction purchases.")],
    [tx("Card processing — Marketplace"), tx("The buyer pays the applicable card processing fee, shown before payment.")],
    [tx("Card processing — Live Auctions"), tx("A buyer paying with a US credit card pays a card processing line of up to {{max}} of the charge, shown before payment. On any other card, or where a buyer may not be asked to pay it, the seller pays card processing. The rule is the same for every payment in a show, and one combined payment for several wins carries the fixed processing amount once.", { max: feePct(S.cardProcessing.live.buyerMaxRate) })],
    [tx("Sales tax"), tx("Calculated automatically for the buyer's delivery address, including state, county, city and special district taxes, and for the pickup location on Local Pickup. It is added to the buyer's total, shown before payment, and is never part of your earnings or commission.")],
    [tx("Shipping"), tx("Shipping is shown to the buyer before payment. Single cards ship at a low flat price, other items at real package rates for the destination, and you may offer free shipping. If a label costs more than the buyer was charged because of your packing or listing details, the difference comes out of that order's earnings.")],
  ];
  return (
    <section aria-label={tx("Current fee schedule")} className="rounded-xl border border-gold/30 bg-card p-4 sm:p-5" data-testid="seller-fee-schedule">
      <h2 className="text-base font-bold text-gold">{tx("Current fee schedule")}</h2>
      <dl className="mt-3 divide-y divide-border">
        {rows.map(([name, detail]) => <div key={name} className="grid gap-1 py-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:gap-4"><dt className="text-sm font-semibold">{name}</dt><dd className="text-sm text-muted-foreground">{detail}</dd></div>)}
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">{tx("PB Store and PB Bazaar are PullBid Live's own company retail divisions; seller commissions and these fees do not apply to them.")} {tx("Fee schedule version {{version}}.", { version: S.version })}</p>
    </section>
  );
}

/** The seven seller tiers with the new seller promotion, read from the one tier list, and whether they are charged yet. */
function SellerTiersSummary({ heading }: { heading: string }) {
  return (
    <section aria-label={heading} className="space-y-3 rounded-xl border border-gold/30 bg-card p-4 sm:p-5" data-testid="seller-tiers-summary">
      <h2 className="text-base font-bold text-gold">{heading}</h2>
      <TierStatusNote />
      <SellerTierTable compact />
      <p className="text-sm text-muted-foreground">{tx("Each eligible delivered sale counts toward your tier for 30 days. Reaching a tier unlocks its rate at once and protects it for {{days}} days. Marketplace and Live sales count together, in every category.", { days: PROTECTION_DAYS })} {tx("New sellers: {{rate}} for the first {{days}} days or {{cap}} in eligible delivered sales, whichever comes first.", { rate: feePct(TIER_PROMOTION.rate), days: TIER_PROMOTION.days, cap: feeUsd(TIER_PROMOTION.capCents) })}</p>
      <Link to="/seller-tiers" className="inline-block text-sm font-semibold text-gold underline underline-offset-4">{tx("Seller Tiers & Benefits")}</Link>
    </section>
  );
}

/** One company page: the Owner's text, anything this page shows from the platform itself, and its buttons. */
export function SitePageView({ slug, content, preview }: { slug: string; content: SiteContent; preview?: boolean }) {
  const page = content.pages[slug];
  if (!page) return null;
  const column = content.footer.columns.find((col) => col.links.some((l) => l.key === slug));
  const related = (column?.links ?? []).filter((l) => l.show && l.key !== slug && l.to.startsWith("/"));
  const actions = PAGE_ACTIONS[slug] ?? [];
  const btn = "inline-flex min-h-11 items-center justify-center rounded-lg px-5 text-sm font-bold";
  return (
    <article className="mx-auto w-full max-w-3xl space-y-5 px-4 py-6 sm:py-10" data-testid="site-page">
      <header className="space-y-2">
        {column && <p className="text-xs font-bold uppercase tracking-wider text-gold">{tx(column.title)}</p>}
        <h1 className="text-3xl font-black tracking-tight sm:text-4xl">{tx(page.title)}</h1>
      </header>
      <div className="space-y-4 text-base leading-relaxed text-foreground/90">
        {pageBlocks(tx(page.body)).map((b, i) => b.kind === "list"
          ? <ul key={i} className="list-disc space-y-1.5 pl-5 marker:text-gold">{b.items.map((it) => <li key={it}>{it}</li>)}</ul>
          : b.kind === "h" ? <h2 key={i} className="pt-2 text-lg font-bold text-foreground">{b.text}</h2>
          : b.kind === "quote" ? <p key={i} className="border-l-2 border-gold pl-4 text-lg font-semibold text-gold">{b.text}</p>
          : <p key={i}>{b.text}</p>)}
      </div>
      {slug === "seller-fees" && <SellerFeeSchedule />}
      {slug === "seller-fees" && <SellerTiersSummary heading={tx("Seller tiers")} />}
      {slug === "become-a-seller" && <><SellerTiersSummary heading={tx("Selling fee benefits")} /><SellerEarningsCalculator /></>}
      {slug === "contact-us" && (
        <p className="flex items-center gap-2 rounded-xl border border-border bg-card p-4 text-sm"><Mail className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" /><span className="min-w-0">{tx("Email")}: {preview ? <strong>{content.contact.supportEmail}</strong> : <a href={`mailto:${content.contact.supportEmail}`} className="font-semibold text-primary underline">{content.contact.supportEmail}</a>}</span></p>
      )}
      {slug === "cookie-preferences" && <CookieDetails />}
      {actions.length > 0 && (
        <div className="flex flex-wrap gap-3 pt-1">
          {actions.map((a, i) => preview
            ? <span key={a.to} className={`${btn} ${i === 0 ? "bg-gold text-gold-foreground" : "border border-gold/50 text-foreground"}`}>{tx(a.label)}</span>
            : <Link key={a.to} to={a.to as never} className={`${btn} ${i === 0 ? "bg-gold text-gold-foreground hover:opacity-90" : "border border-gold/50 text-foreground hover:bg-gold/10"}`}>{tx(a.label)}</Link>)}
        </div>
      )}
      {related.length > 0 && !preview && (
        <nav aria-label={tx("More in this section")} className="border-t border-border pt-5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{tx("More in this section")}</h2>
          <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1">{related.map((l) => <li key={l.key}><Link to={l.to as never} className="inline-block py-1.5 text-sm text-primary hover:underline">{tx(l.label)}</Link></li>)}</ul>
        </nav>
      )}
    </article>
  );
}
