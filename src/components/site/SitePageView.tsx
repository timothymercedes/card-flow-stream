import { Link } from "@tanstack/react-router";
import { Mail } from "lucide-react";
import { tx } from "@/lib/phase2Text";
import { COMMISSION_BASE_RATE, COMMISSION_TIER_CENTS, COMMISSION_UPPER_RATE, LIVE_BUYER_PAID_TRANSACTIONS, LIVE_PLATFORM_FEE_CAP_CENTS, LIVE_PLATFORM_FEE_RATE, MARKETPLACE_BUYER_FEE_CENTS, VIP_THRESHOLD_CENTS } from "@/lib/feePolicy";
import { PAGE_ACTIONS, pageBlocks, type SiteContent } from "@/lib/siteContent";

const pct = (rate: number) => `${Math.round(rate * 1000) / 10}%`;
const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: cents % 100 ? 2 : 0 })}`;

/** The seller fee schedule, read from the same rules checkout uses, so this page can never show a rate that is not charged. */
function SellerFeeSchedule() {
  const rows: [string, string][] = [
    [tx("Seller commission — Marketplace and Live sales"), tx("{{base}} on your first {{tier}} of eligible sales each week, {{upper}} on sales above that. Weeks run Monday to Sunday, Eastern Time.", { base: pct(COMMISSION_BASE_RATE), tier: usd(COMMISSION_TIER_CENTS), upper: pct(COMMISSION_UPPER_RATE) })],
    [tx("VIP review"), tx("Weeks with {{amount}} or more in verified delivered sales are reviewed by our team; when approved, that week's commission is credited back to a flat {{base}}.", { amount: usd(VIP_THRESHOLD_CENTS), base: pct(COMMISSION_BASE_RATE) })],
    [tx("Marketplace buyer platform fee"), MARKETPLACE_BUYER_FEE_CENTS === 0 ? tx("None.") : usd(MARKETPLACE_BUYER_FEE_CENTS)],
    [tx("Live show buyer platform fee"), tx("{{rate}} of the purchase, never more than {{cap}}, on a buyer's first {{count}} payments in a show. No platform fee after that.", { rate: pct(LIVE_PLATFORM_FEE_RATE), cap: usd(LIVE_PLATFORM_FEE_CAP_CENTS), count: LIVE_BUYER_PAID_TRANSACTIONS })],
  ];
  return (
    <section aria-label={tx("Current fee schedule")} className="rounded-xl border border-gold/30 bg-card p-4 sm:p-5" data-testid="seller-fee-schedule">
      <h2 className="text-base font-bold text-gold">{tx("Current fee schedule")}</h2>
      <dl className="mt-3 divide-y divide-border">
        {rows.map(([name, detail]) => <div key={name} className="grid gap-1 py-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:gap-4"><dt className="text-sm font-semibold">{name}</dt><dd className="text-sm text-muted-foreground">{detail}</dd></div>)}
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">{tx("Card processing, shipping and sales tax are shown at checkout. PB Bazaar and PB Hub are company retail and follow their own pricing. Promotional rates apply only to sellers our team has enrolled.")}</p>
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
      {slug === "contact-us" && (
        <p className="flex items-center gap-2 rounded-xl border border-border bg-card p-4 text-sm"><Mail className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" /><span className="min-w-0">{tx("Email")}: {preview ? <strong>{content.contact.supportEmail}</strong> : <a href={`mailto:${content.contact.supportEmail}`} className="font-semibold text-primary underline">{content.contact.supportEmail}</a>}</span></p>
      )}
      {slug === "cookie-preferences" && <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">{tx("PullBid Live currently uses only the storage needed to keep you signed in, remember your settings and protect your account. There are no optional advertising cookies to switch off.")}</p>}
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
