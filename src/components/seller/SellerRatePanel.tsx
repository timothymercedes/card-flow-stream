import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Award, Gift } from "lucide-react";
import { SellerTierTable } from "@/components/pricing/SellerTierTable";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { getMySellingRate } from "@/lib/sellerRate.functions";
import { ratePct, tierByKey } from "@/lib/sellerTiers";
import { INTRO_PROMO_DAYS, PROMO_SUMMARY } from "@/lib/introPromotion";
import { SellerCostNote } from "./ProceedsEstimate";
import { Bar, Figure, PreviewNote, RateAlerts, RateFigures, RateHistory, day, usd, usd0 } from "./SellerRateParts";

export const PROMO_STATUS: Record<string, string> = { eligible: "Waiting to start", awaiting_first_sale: "Waiting for your first sale", active: "Active", extended: "Extended", cap_reached: "Limit reached", expired: "Ended", revoked: "Ended" };
/** The offer is charged in these three states: approved and waiting for the first paid sale, inside the 14 days, and extended. */
const PROMO_OPEN = ["awaiting_first_sale", "active", "extended"];
export const sellingRateQuery = { queryKey: ["my-selling-rate"] as const, staleTime: 60_000 };

/** Seller Hub → My Selling Rate. Every figure is read from the seller's saved orders and promotion records; when they cannot be read the panel says so and shows no number. */
export function SellerRatePanel() {
  useTxLanguage();
  const load = useServerFn(getMySellingRate);
  const q = useQuery({ ...sellingRateQuery, queryFn: () => load() });
  if (q.isLoading) return <div className="h-64 animate-pulse rounded-2xl bg-card" aria-label={tx("Loading your selling rate")} />;
  if (q.isError || !q.data?.ok) return <div role="alert" className="pb-panel p-4 text-sm">{tx("Your selling rate could not be loaded right now.")} <button type="button" className="font-semibold text-primary underline" onClick={() => void q.refetch()}>{tx("Try again")}</button></div>;
  const r = q.data.rate, tier = tierByKey(r.current.tier);
  const promoOn = !!r.promo && PROMO_OPEN.includes(r.promo.status);
  // Under the tiers a seller in the promotion pays whichever valid rate is lower.
  const charged = promoOn && r.promo ? Math.min(r.promo.rateBps, r.current.rateBps) : r.current.rateBps;
  return (
    <div className="space-y-4" data-testid="seller-rate-panel">
      <section className="overflow-hidden rounded-2xl border border-gold/40 bg-card">
        <div className="grid gap-4 bg-linear-to-r from-gold/15 to-transparent p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-6">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-gold"><Award className="h-4 w-4" aria-hidden="true" />{tx("My Selling Rate")}</p>
            {r.tiersActive ? <>
              <p className="mt-2 text-5xl font-black tabular-nums">{ratePct(charged)}</p>
              <p className="mt-1 text-sm text-muted-foreground">{promoOn && r.promo && r.promo.rateBps < r.current.rateBps ? tx("New seller promotion. Your own rate is {{rate}} ({{tier}}).", { rate: ratePct(r.current.rateBps), tier: tx(tier.name) }) : r.current.source === "custom" ? tx("Personal agreement. Your tier is {{tier}}.", { tier: tx(tier.name) }) : r.current.protectedUntil ? tx("{{tier}} tier, protected until {{date}}.", { tier: tx(tier.name), date: day(r.current.protectedUntil) }) : tx("{{tier}} tier.", { tier: tx(tier.name) })}</p>
            </> : <>
              <p className="mt-2 text-2xl font-black sm:text-3xl">{promoOn && r.promo ? tx("{{rate}} new seller promotion", { rate: ratePct(r.promo.rateBps) }) : r.weeklyRule ? tx("{{base}} on your first {{tier}} each week, {{upper}} above", { base: ratePct(r.weeklyRule.baseRateBps), tier: usd0(r.weeklyRule.weeklyTierCents), upper: ratePct(r.weeklyRule.upperRateBps) }) : "—"}</p>
              <p className="mt-1 text-sm text-muted-foreground">{tx("This is the selling fee charged on your sales today.")}</p>
            </>}
          </div>
          <div className="rounded-xl border border-gold/40 bg-background/70 p-3 text-center sm:min-w-44">
            <p className="text-xs text-muted-foreground">{r.tiersActive ? tx("Current seller tier") : tx("Your tier under the new tiers")}</p>
            <p className="text-2xl font-black text-gold">{tx(tier.name)}</p>
            <p className="text-sm font-semibold tabular-nums">{ratePct(tier.rateBps)}</p>
          </div>
        </div>
        {!r.tiersActive && <div className="px-4 pb-4 sm:px-6"><PreviewNote /></div>}
      </section>

      <SellerCostNote withLink={false} />
      <RateAlerts r={r} />

      <section className="pb-panel p-4 sm:p-6" aria-label={tx("Tier progress and rate protection")}>
        <h3 className="mb-3 text-lg font-black">{tx("Tier progress and rate protection")}</h3>
        <RateFigures r={r} />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Figure label={tx("Selling fees charged in the last 30 days")} value={usd(r.last30.feesChargedCents)} />
          <Figure label={tx("Selling fee savings in the last 30 days")} value={usd(r.last30.savingsCents)} hint={tx("Compared with the Standard 8% on the same sales.")} />
        </div>
        <p className="mt-3 text-xs text-muted-foreground">{tx("Shipping, sales tax, cancelled, refunded and disputed orders do not count. Marketplace and Live sales count together.")}</p>
      </section>

      {r.promo && (
        <section className="rounded-2xl border border-primary/40 bg-card p-4 sm:p-6" aria-label={tx("New seller promotion progress")} data-testid="seller-promo-progress">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <h3 className="flex items-center gap-2 text-lg font-black"><Gift className="h-5 w-5 text-primary" aria-hidden="true" />{tx("New seller promotion")} · {ratePct(r.promo.rateBps)}</h3>
            <span className="rounded-full bg-primary/15 px-2.5 py-1 text-xs font-bold text-primary">{tx(PROMO_STATUS[r.promo.status] ?? r.promo.status)}</span>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">{tx(PROMO_SUMMARY, { rate: ratePct(r.promo.rateBps), days: INTRO_PROMO_DAYS, sales: r.promo.minSales, cap: usd0(r.promo.capCents) })} {tx("These sales also count toward your regular tier, and if your own rate is lower you pay your own rate.")}</p>
          <div className="mt-3"><Bar percent={Math.min(100, Math.round(((r.promo.deliveredCents + r.promo.awaitingDeliveryCents) / Math.max(1, r.promo.capCents)) * 100))} label={tx("Promotional allowance used")} /></div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Figure label={tx("Days remaining")} value={r.promo.daysRemaining == null ? "—" : String(r.promo.daysRemaining)}
              hint={r.promo.status === "eligible" ? tx("Starts when our team activates it.") : !r.promo.expiresAt ? tx("Your {{days}} days start with your first paid sale.", { days: INTRO_PROMO_DAYS })
                : r.promo.status === "extended" ? tx("Your {{days}} days ended {{date}}. The offer continues until you complete {{goal}} sales or reach the limit.", { days: INTRO_PROMO_DAYS, date: day(r.promo.expiresAt), goal: r.promo.minSales })
                : tx("Guaranteed until {{date}}", { date: day(r.promo.expiresAt) })} />
            <Figure label={tx("Completed sales")} value={tx("{{done}} of {{goal}}", { done: r.promo.completedSales, goal: r.promo.minSales })} hint={tx("Eligible successful payments; delivery is not required. Refunded, cancelled or disputed sales do not count.")} />
            <Figure label={tx("Delivered sales")} value={usd(r.promo.deliveredCents)} />
            <Figure label={tx("Sales awaiting delivery")} value={usd(r.promo.awaitingDeliveryCents)} />
            <Figure label={tx("Remaining promotional allowance")} value={usd(r.promo.remainingCents)} />
            <Figure label={tx("Promotional savings")} value={usd(r.promo.savingsCents)} hint={tx("Regular fee minus the promotional fee on these sales.")} />
            <Figure label={tx("Rate after the promotion ends")} value={r.tiersActive ? ratePct(r.current.rateBps) : r.weeklyRule ? `${ratePct(r.weeklyRule.baseRateBps)} / ${ratePct(r.weeklyRule.upperRateBps)}` : "—"} hint={r.tiersActive ? tx("{{tier}} tier.", { tier: tx(tier.name) }) : tx("The current weekly schedule.")} />
          </div>
        </section>
      )}

      <RateHistory r={r} />

      <section className="pb-panel p-4 sm:p-6" aria-label={tx("All seller tiers")}>
        <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3"><h3 className="text-lg font-black">{tx("All tiers")}</h3><Link to="/seller-tiers" className="text-sm font-bold text-primary hover:underline">{tx("Seller Tiers & Benefits")}</Link></div>
        <SellerTierTable current={tier.key} compact />
        <p className="mt-3 text-xs text-muted-foreground">{tx("Selling fee tiers are separate from card processing and from payout timing and holds.")}</p>
      </section>
    </div>
  );
}
