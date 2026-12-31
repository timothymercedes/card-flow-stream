import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { getMySellingRate } from "@/lib/sellerRate.functions";
import { chargedRateBps, estimateOfferProceeds, LOWER_COSTS_MESSAGE } from "@/lib/sellerProceeds";
import { ratePct, tierByKey } from "@/lib/sellerTiers";
import { tx, useTxLanguage } from "@/lib/phase2Text";
// Same cache entry as Seller Hub → My Selling Rate, so the rate is read once.
const sellingRateQuery = { queryKey: ["my-selling-rate"] as const, staleTime: 60_000 };

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

/**
 * Seller only: what the seller would keep at this price, from their own recorded rate. Shown before accepting or
 * countering an offer. It is an estimate, never a promise, and renders nothing when the rate cannot be read.
 */
export function ProceedsEstimate({ priceCents, label }: { priceCents: number | null | undefined; label?: string }) {
  useTxLanguage();
  const load = useServerFn(getMySellingRate);
  const q = useQuery({ ...sellingRateQuery, queryFn: () => load() });
  if (!priceCents || priceCents <= 0 || !q.data?.ok) return null;
  const rate = chargedRateBps(q.data.rate);
  const e = rate == null ? null : estimateOfferProceeds({ priceCents, rateBps: rate, sellerPaysProcessing: q.data.sellerPaysProcessing });
  if (!e) return null;
  const tier = tierByKey(q.data.rate.current.tier);
  return (
    <div data-testid="proceeds-estimate" className="mt-2 rounded-lg border border-border bg-muted/30 p-2 text-[11px]">
      <p className="font-bold">{label ?? tx("If you accept {{price}}", { price: usd(e.priceCents) })}</p>
      <dl className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 tabular-nums">
        <dt className="min-w-0 text-muted-foreground">{tx("Selling fee ({{rate}}, {{tier}})", { rate: ratePct(e.rateBps), tier: tx(tier.name) })}</dt><dd>−{usd(e.sellingFeeCents)}</dd>
        {e.processingOnItemCents != null && <><dt className="min-w-0 text-muted-foreground">{tx("Card processing on the item price")}</dt><dd>−{usd(e.processingOnItemCents)}</dd></>}
        <dt className="min-w-0 font-semibold">{tx("You would keep about")}</dt><dd className="font-bold text-primary">{usd(e.estimatedNetCents)}</dd>
      </dl>
      <p className="mt-1 text-muted-foreground">
        {e.processingOnItemCents != null ? tx("Estimate only. Card processing also applies to the shipping and sales tax the buyer pays, so the final amount is set at payment.") : tx("Estimate only. The final amount is set when the buyer pays.")}
        {" "}{tx("The buyer never sees these figures.")}
      </p>
    </div>
  );
}

/** One short, truthful note about selling costs, for onboarding and Seller Tier & Benefits. */
export function SellerCostNote({ withLink = true }: { withLink?: boolean }) {
  useTxLanguage();
  return (
    <div data-testid="seller-cost-note" className="rounded-xl border border-gold/40 bg-gold/5 p-3 text-xs">
      <p className="font-semibold">{tx(LOWER_COSTS_MESSAGE)}</p>
      <p className="mt-1 text-muted-foreground">{tx("Your selling fee is a percentage of the item price only, and it goes down as your delivered sales grow. Before you accept or counter an offer, you see an estimate of what you would keep. It is an estimate, not a guarantee of profit.")}
        {withLink ? <> <Link to="/seller-tiers" className="font-semibold text-primary underline">{tx("Seller Tiers & Benefits")}</Link></> : null}</p>
    </div>
  );
}
