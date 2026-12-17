import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { TIER_PROMOTION, APPROVED_FEE_SCHEDULE as S, feePct, feeUsd } from "@/lib/approvedFeeSchedule";
import { getOwnerSellerPricing } from "@/lib/sellerRate.functions";
import { PROTECTION_DAYS, SELLER_TIERS, SELLER_TIERS_VERSION, ratePct, tierByKey } from "@/lib/sellerTiers";

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (s: string) => new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });

/** Owner Finance → Sellers: the seller tiers, whether they are charged yet, and where each seller stands on the rolling 30 days. Reads only. */
export function SellerPricingCard() {
  const load = useServerFn(getOwnerSellerPricing);
  const q = useQuery({ queryKey: ["owner-seller-pricing"], queryFn: () => load(), staleTime: 60_000 });
  const p = q.data?.ok ? q.data.pricing : null;
  return (
    <section className="rounded-xl border border-gold/30 bg-card p-4" aria-label="Seller pricing" data-testid="owner-seller-pricing">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <h2 className="text-base font-bold text-gold">Seller pricing — rolling 30-day tiers with rate protection</h2>
        <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${p?.tiersActive ? "bg-primary/15 text-primary" : "bg-amber-500/15 text-amber-400"}`}>{p == null ? "—" : p.tiersActive ? "Charged on sales" : "Prepared, not charged yet"}</span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">Schedule {SELLER_TIERS_VERSION}. Each eligible delivered sale counts for 30 days; a tier is unlocked at once and its rate is protected for {PROTECTION_DAYS} days. {p && !p.tiersActive && `Real sales are still charged under the weekly schedule (${feePct(S.commission.baseRate)} on the first ${feeUsd(S.commission.weeklyTierCents)} a week, ${feePct(S.commission.upperRate)} above) and new-seller enrollments are still ${feePct(S.firstTimeSeller.rate)}; they become ${feePct(TIER_PROMOTION.rate)} when the tiers start. The figures below show where each seller would stand.`}</p>
      <ul className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4 xl:grid-cols-7">
        {SELLER_TIERS.map((t) => <li key={t.key} className="rounded-lg border border-border p-2"><p className="text-[11px] font-bold uppercase text-gold">{t.name}</p><p className="text-lg font-black tabular-nums">{ratePct(t.rateBps)}</p><p className="text-[11px] text-muted-foreground">from {usd(t.minCents).replace(".00", "")}</p>{p && <p className="mt-1 text-[11px] font-semibold tabular-nums">{p.tierCounts[t.key]} {p.tierCounts[t.key] === 1 ? "seller" : "sellers"}</p>}</li>)}
      </ul>
      {q.isLoading && <div className="mt-3 h-24 animate-pulse rounded-lg bg-muted" />}
      {!q.isLoading && !p && <p role="alert" className="mt-3 text-sm">Seller standings could not be read right now. <button type="button" className="font-semibold text-primary underline" onClick={() => void q.refetch()}>Try again</button></p>}
      {p && <>
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          <div className="rounded-lg bg-muted p-3"><p className="text-xs text-muted-foreground">Sellers with delivered sales (last 120 days)</p><p className="text-lg font-black tabular-nums">{p.sellerCount}</p></div>
          <div className="rounded-lg bg-muted p-3"><p className="text-xs text-muted-foreground">Eligible delivered sales, last 30 days</p><p className="text-lg font-black tabular-nums">{usd(p.rollingTotalCents)}</p></div>
          <div className="rounded-lg bg-muted p-3"><p className="text-xs text-muted-foreground">Sellers with a protected rate</p><p className="text-lg font-black tabular-nums">{p.protectedCount}</p></div>
        </div>
        {p.sellers.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No seller has an eligible delivered sale in the last 120 days.</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead className="text-xs text-muted-foreground"><tr><th className="py-2 font-semibold">Seller</th><th className="py-2 text-right font-semibold">30-day sales</th><th className="py-2 text-right font-semibold">Tier and rate</th><th className="py-2 text-right font-semibold">Protected until</th><th className="py-2 text-right font-semibold">At the next review</th><th className="py-2 text-right font-semibold">Needed to keep</th></tr></thead>
              <tbody className="divide-y divide-border">
                {p.sellers.map((s) => <tr key={s.sellerId}><td className="max-w-40 truncate py-2 font-semibold">{s.username ? `@${s.username}` : "—"}</td><td className="py-2 text-right tabular-nums">{usd(s.rollingCents)}</td><td className="py-2 text-right"><span className="text-gold">{tierByKey(s.tier).name}</span> · {ratePct(s.rateBps)}</td><td className="py-2 text-right tabular-nums">{s.protectedUntil ? day(s.protectedUntil) : "—"}</td><td className="py-2 text-right"><span className="text-gold">{tierByKey(s.projectedTier).name}</span> · {ratePct(s.projectedRateBps)}</td><td className="py-2 text-right tabular-nums">{s.protectedUntil ? usd(s.neededToKeepCents) : "—"}</td></tr>)}
              </tbody>
            </table>
            {p.sellerCount > p.sellers.length && <p className="mt-2 text-xs text-muted-foreground">Showing the {p.sellers.length} sellers with the most 30-day sales of {p.sellerCount}.</p>}
          </div>
        )}
        {!p.agreementsReady && <p className="mt-3 text-xs text-muted-foreground">Personal seller agreements, the fraud review that removes a seller's protection, the saved rate history and seller notices are part of the prepared database change and become available once you approve it.</p>}
      </>}
    </section>
  );
}
