import { useId, useState } from "react";
import { Calculator } from "lucide-react";
import { tx } from "@/lib/phase2Text";
import { ILLUSTRATIVE_TRADITIONAL, SELLER_TIERS, estimateSellerEarnings, ratePct, tierByKey, tierForSales, type SellerTierKey } from "@/lib/sellerTiers";

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (v: string, max: number) => { const n = Number(v.replace(/[^0-9.]/g, "")); return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : 0; };
const field = "min-h-11 w-full rounded-lg border border-input bg-background px-3 text-base tabular-nums";

/**
 * Seller earnings and savings calculator. Works entirely on the visitor's own numbers; nothing is sent or saved. The
 * comparison is an example, not any company's rate, and the PullBid Live side shows the selling fee only unless the
 * visitor adds card processing, because card processing is a separate line that the seller pays on some payments.
 */
export function SellerEarningsCalculator() {
  const id = useId();
  const [sales, setSales] = useState(20_000), [average, setAverage] = useState(50), [count, setCount] = useState(400);
  const [tier, setTier] = useState<SellerTierKey | "auto">("auto"), [withProcessing, setWithProcessing] = useState(false);
  const applied = tier === "auto" ? tierForSales(sales * 100) : tierByKey(tier);
  const r = estimateSellerEarnings({ salesCents: Math.round(sales * 100), transactions: count, rateBps: applied.rateBps, includeSellerProcessing: withProcessing });
  const onSales = (v: string) => { const s = num(v, 10_000_000); setSales(s); if (average > 0) setCount(Math.round(s / average)); };
  const onAverage = (v: string) => { const a = num(v, 1_000_000); setAverage(a); if (a > 0) setCount(Math.round(sales / a)); };
  const onCount = (v: string) => { const n = Math.floor(num(v, 1_000_000)); setCount(n); setSales(Math.round(n * average * 100) / 100); };
  const out: [string, string, boolean?][] = [
    [tx("Estimated PullBid Live selling fee ({{rate}})", { rate: ratePct(applied.rateBps) }), usd(r.pullbidFeeCents)],
    ...(withProcessing ? [[tx("Card processing in this example"), usd(r.pullbidProcessingCents)] as [string, string]] : []),
    [tx("Illustrative traditional platform fees"), usd(r.traditionalFeeCents)],
    [tx("Estimated seller earnings on PullBid Live"), usd(r.pullbidEarningsCents)],
    [tx("Potential savings in 30 days"), usd(r.periodSavingsCents), true],
    [tx("Potential annual savings"), usd(r.annualSavingsCents), true],
  ];
  return (
    <section aria-labelledby={`${id}-h`} data-testid="seller-calculator" className="rounded-2xl border border-gold/30 bg-card p-4 sm:p-6">
      <h2 id={`${id}-h`} className="flex items-center gap-2 text-xl font-black tracking-tight"><Calculator className="h-5 w-5 text-gold" aria-hidden="true" />{tx("Seller earnings calculator")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{tx("Enter your own numbers to see an estimate. Nothing you type is saved.")}</p>
      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <div className="grid content-start gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-semibold" htmlFor={`${id}-s`}>{tx("Delivered sales in 30 days ($)")}<input id={`${id}-s`} inputMode="decimal" className={field} value={sales} onChange={(e) => onSales(e.target.value)} /></label>
          <label className="grid gap-1 text-sm font-semibold" htmlFor={`${id}-a`}>{tx("Average transaction amount ($)")}<input id={`${id}-a`} inputMode="decimal" className={field} value={average} onChange={(e) => onAverage(e.target.value)} /></label>
          <label className="grid gap-1 text-sm font-semibold" htmlFor={`${id}-n`}>{tx("Number of transactions")}<input id={`${id}-n`} inputMode="numeric" className={field} value={count} onChange={(e) => onCount(e.target.value)} /></label>
          <label className="grid gap-1 text-sm font-semibold" htmlFor={`${id}-t`}>{tx("PullBid Live selling fee tier")}
            <select id={`${id}-t`} className={field} value={tier} onChange={(e) => setTier(e.target.value as SellerTierKey | "auto")}>
              <option value="auto">{tx("Match my sales volume")}</option>
              {SELLER_TIERS.map((t) => <option key={t.key} value={t.key}>{tx(t.name)} — {ratePct(t.rateBps)}</option>)}
            </select>
          </label>
          <label className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 text-sm sm:col-span-2" htmlFor={`${id}-p`}>
            <input id={`${id}-p`} type="checkbox" className="mt-1 h-4 w-4" checked={withProcessing} onChange={(e) => setWithProcessing(e.target.checked)} />
            <span>{tx("Also subtract card processing on the PullBid Live side (use this for payments where the seller pays it)")}</span>
          </label>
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
      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
        {tx("This is an illustrative example only. The comparison uses a {{fee}} selling fee plus {{pct}} and {{fixed}} of seller-paid card processing per transaction; it is not the rate of any particular company, and fees on other platforms vary. On PullBid Live card processing is a separate line from the selling fee and on some payments the seller pays it, which lowers these figures. Shipping and sales tax are not included. The yearly figure is twelve 30-day periods at the same sales. Estimates are not a promise of earnings or savings.", {
          fee: ratePct(ILLUSTRATIVE_TRADITIONAL.feeBps), pct: ratePct(ILLUSTRATIVE_TRADITIONAL.processingBps), fixed: usd(ILLUSTRATIVE_TRADITIONAL.processingFixedCents),
        })}
      </p>
    </section>
  );
}
