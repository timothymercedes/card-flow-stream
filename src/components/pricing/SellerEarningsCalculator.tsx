import { useId, useState } from "react";
import { Calculator } from "lucide-react";
import { tx } from "@/lib/phase2Text";
import { APPROVED_FEE_SCHEDULE, feePct, feeUsd } from "@/lib/approvedFeeSchedule";
import { ILLUSTRATIVE_TRADITIONAL, ratePct } from "@/lib/sellerTiers";
import { CARD_PROCESSING, sellerEarningsEstimate, type SaleChannel } from "@/lib/sellerEarningsEstimate";

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (v: string, max: number) => { const n = Number(v.replace(/[^0-9.]/g, "")); return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : 0; };
const field = "min-h-11 w-full rounded-lg border border-input bg-background px-3 text-base tabular-nums";

/**
 * Seller earnings calculator. The visitor enters delivered sales and an average sale; the number of transactions,
 * the tier, the selling fee and card processing are all worked out from the approved fee rules, so the figures can
 * never disagree with each other. Nothing is sent or saved. The comparison is an example, not any company's rate.
 */
export function SellerEarningsCalculator() {
  const id = useId();
  const [sales, setSales] = useState(20_000), [average, setAverage] = useState(50), [channel, setChannel] = useState<SaleChannel>("marketplace");
  const r = sellerEarningsEstimate({ salesCents: Math.round(sales * 100), averageCents: Math.round(average * 100), channel });
  const live = channel === "live", c = APPROVED_FEE_SCHEDULE.commission;
  const range = (best: number, lowest: number) => (best === lowest ? usd(best) : `${usd(lowest)} – ${usd(best)}`);
  const out: [string, string, boolean?][] = [
    [tx("Delivered sales in 30 days"), usd(r.salesCents)],
    [tx("Estimated number of transactions"), r.transactions.toLocaleString("en-US")],
    [tx("Seller tier at this sales volume"), `${tx(r.tier.name)} — ${ratePct(r.tier.rateBps)}`],
    [r.tiersActive ? tx("Selling fee ({{rate}})", { rate: ratePct(r.tier.rateBps) }) : tx("Selling fee today ({{base}} on the first {{tier}} each week, {{upper}} above)", { base: feePct(c.baseRate), tier: feeUsd(c.weeklyTierCents), upper: feePct(c.upperRate) }), usd(r.sellingFeeCents)],
    [tx("Card processing you pay"), live ? range(r.sellerProcessingMaxCents, 0) : usd(0)],
    [tx("Estimated seller proceeds"), range(r.proceedsCents, r.proceedsLowestCents)],
    [tx("Potential savings in 30 days"), range(r.monthlySavingsCents, r.monthlySavingsLowestCents), true],
    [tx("Potential annual savings"), range(r.annualSavingsCents, r.annualSavingsLowestCents), true],
  ];
  return (
    <section aria-labelledby={`${id}-h`} data-testid="seller-calculator" className="rounded-2xl border border-gold/30 bg-card p-4 sm:p-6">
      <h2 id={`${id}-h`} className="flex items-center gap-2 text-xl font-black tracking-tight"><Calculator className="h-5 w-5 text-gold" aria-hidden="true" />{tx("Seller earnings calculator")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{tx("Enter your own numbers to see an estimate. Nothing you type is saved.")}</p>
      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <div className="grid content-start gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-semibold sm:col-span-2" htmlFor={`${id}-c`}>{tx("Where you sell")}
            <select id={`${id}-c`} className={field} value={channel} onChange={(e) => setChannel(e.target.value === "live" ? "live" : "marketplace")}>
              <option value="marketplace">{tx("Marketplace")}</option>
              <option value="live">{tx("Live Auctions")}</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold" htmlFor={`${id}-s`}>{tx("Delivered sales in 30 days ($)")}<input id={`${id}-s`} inputMode="decimal" className={field} value={sales} onChange={(e) => setSales(num(e.target.value, 10_000_000))} /></label>
          <label className="grid gap-1 text-sm font-semibold" htmlFor={`${id}-a`}>{tx("Average transaction amount ($)")}<input id={`${id}-a`} inputMode="decimal" className={field} value={average} onChange={(e) => setAverage(num(e.target.value, 1_000_000))} /></label>
          <p className="text-sm text-muted-foreground sm:col-span-2" data-testid="calculator-count">
            {r.transactions === 0 ? tx("Enter your delivered sales to see an estimate.") : tx("That is about {{count}} transactions of {{average}} each.", { count: r.transactions.toLocaleString("en-US"), average: usd(r.averageCents) })}
            {r.averageAdjusted && <> {tx("Your average is larger than your sales, so this counts as one transaction.")}</>}
          </p>
          <p className="text-sm text-muted-foreground sm:col-span-2">
            {live
              ? tx("Live Auctions: buyers pay card processing where their card and location allow it. On the payments where they cannot be charged it, you pay {{pct}} plus {{fixed}} per payment, so the figures show both ends.", { pct: ratePct(CARD_PROCESSING.bps), fixed: usd(CARD_PROCESSING.fixedCents) })
              : tx("Marketplace: buyers pay card processing, so none is taken from your sale.")}
          </p>
        </div>
        <dl aria-live="polite" className="divide-y divide-border rounded-xl border border-border bg-background/60 px-4">
          {out.map(([label, value, strong]) => (
            <div key={label} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 py-3">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className={`tabular-nums ${strong ? "text-xl font-black text-gold" : "text-base font-bold"}`}>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      {!r.tiersActive && <p className="mt-4 text-xs leading-relaxed text-muted-foreground">{tx("The seller tiers are prepared and not charged yet. Until they start, the selling fee is the weekly rate shown above, and this estimate spreads your sales evenly across the weeks.")}</p>}
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        {tx("The savings compare with an illustrative example only: a {{fee}} selling fee plus {{pct}} and {{fixed}} of seller-paid card processing per transaction. It is not the rate of any particular company, and fees on other platforms vary. Shipping, sales tax, refunds and promotions are not included.", {
          fee: ratePct(ILLUSTRATIVE_TRADITIONAL.feeBps), pct: ratePct(ILLUSTRATIVE_TRADITIONAL.processingBps), fixed: usd(ILLUSTRATIVE_TRADITIONAL.processingFixedCents),
        })}
      </p>
    </section>
  );
}
