import { Link } from "@tanstack/react-router";
import { Award, Info } from "lucide-react";
import { tx } from "@/lib/phase2Text";
import { TIER_PROMOTION, feePct, feeUsd } from "@/lib/approvedFeeSchedule";
import { SELLER_TIERS, SELLER_TIERS_ACTIVE, ratePct, type SellerTierKey } from "@/lib/sellerTiers";

/** Says plainly whether the seller tiers are charged today. Shown wherever the tiers appear, so no page can suggest a rate that is not yet charged. */
export function TierStatusNote({ className = "" }: { className?: string }) {
  if (SELLER_TIERS_ACTIVE) return null;
  return (
    <p role="note" data-testid="tier-status-note" className={`grid grid-cols-[auto_minmax(0,1fr)] gap-2 rounded-lg border border-gold/40 bg-gold/10 p-3 text-sm ${className}`}>
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
      <span>{tx("These seller tiers and the {{rate}} new seller rate are approved and will start on a date PullBid Live announces. Until then, sales are charged under the current schedule on the Seller Fees page.", { rate: feePct(TIER_PROMOTION.rate) })} <Link to="/info/$slug" params={{ slug: "seller-fees" }} className="font-semibold text-gold underline underline-offset-4">{tx("Seller Fees")}</Link></span>
    </p>
  );
}

/** The seven tiers, read from the one tier list. `current` marks the seller's own tier. */
export function SellerTierTable({ current, compact }: { current?: SellerTierKey; compact?: boolean }) {
  return (
    <ul data-testid="seller-tier-table" className={`grid gap-3 ${compact ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-7" : "grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-7"}`}>
      {SELLER_TIERS.map((t, i) => {
        const mine = current === t.key;
        return (
          <li key={t.key} aria-current={mine ? "true" : undefined} className={`relative overflow-hidden rounded-xl border p-4 ${mine ? "border-gold bg-gold/10" : "border-gold/25 bg-card"}`}>
            <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-gold" style={{ opacity: 0.34 + i * 0.11 }} />
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gold"><Award className="h-3.5 w-3.5" aria-hidden="true" />{tx(t.name)}</p>
            <p className="mt-2 text-3xl font-black tabular-nums">{ratePct(t.rateBps)}</p>
            <p className="text-xs text-muted-foreground">{tx("selling fee")}</p>
            <p className="mt-3 text-sm font-semibold tabular-nums">{t.minCents === 0 ? tx("From {{amount}}", { amount: "$0" }) : tx("From {{amount}}", { amount: feeUsd(t.minCents) })}</p>
            <p className="text-xs text-muted-foreground">{tx("eligible delivered sales in the last 30 days")}</p>
            {mine && <p className="mt-2 inline-block rounded-full bg-gold px-2 py-0.5 text-[11px] font-bold text-gold-foreground">{tx("Your tier")}</p>}
          </li>
        );
      })}
    </ul>
  );
}
