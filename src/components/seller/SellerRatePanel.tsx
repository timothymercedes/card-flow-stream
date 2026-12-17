import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Award, Gift, TrendingUp } from "lucide-react";
import { SellerTierTable, TierStatusNote } from "@/components/pricing/SellerTierTable";
import { getMySellingRate } from "@/lib/sellerRate.functions";
import { ratePct, tierByKey, tierProgress } from "@/lib/sellerTiers";

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (s: string, extra: Intl.DateTimeFormatOptions = {}) => new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York", ...extra });
const monthName = (s: string) => new Date(new Date(s).getTime() + 12 * 3_600_000).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "America/New_York" });

function Figure({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return <div className="rounded-xl border border-border bg-background/60 p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-xl font-black tabular-nums">{value}</p>{hint && <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{hint}</p>}</div>;
}
function Bar({ percent, label }: { percent: number; label: string }) {
  return <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-3 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-gold" style={{ width: `${percent}%` }} /></div>;
}
const PROMO_STATUS: Record<string, string> = { eligible: "Waiting to start", active: "Active", cap_reached: "Limit reached", expired: "Ended", revoked: "Ended" };

/** Seller Hub → My Selling Rate. Every figure is read from the seller's saved orders and promotion records; when they cannot be read the panel says so and shows no number. */
export function SellerRatePanel() {
  const load = useServerFn(getMySellingRate);
  const q = useQuery({ queryKey: ["my-selling-rate"], queryFn: () => load(), staleTime: 60_000 });
  if (q.isLoading) return <div className="h-64 animate-pulse rounded-2xl bg-card" aria-label="Loading your selling rate" />;
  if (q.isError || !q.data?.ok) return <div role="alert" className="pb-panel p-4 text-sm">Your selling rate could not be loaded right now. <button type="button" className="font-semibold text-primary underline" onClick={() => void q.refetch()}>Try again</button></div>;
  const r = q.data.rate, tier = tierByKey(r.current.tier), progress = tierProgress(r.thisMonth.deliveredCents), projected = progress.tier;
  const lastDay = new Date(new Date(r.periodEnd).getTime() - 1).toISOString();
  const promoOn = r.promo?.status === "active";
  return (
    <div className="space-y-4" data-testid="seller-rate-panel">
      <section className="overflow-hidden rounded-2xl border border-gold/40 bg-card">
        <div className="grid gap-4 bg-linear-to-r from-gold/15 to-transparent p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-6">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-gold"><Award className="h-4 w-4" aria-hidden="true" />My Selling Rate</p>
            {r.tiersActive ? <>
              <p className="mt-2 text-5xl font-black tabular-nums">{promoOn && r.promo ? ratePct(r.promo.rateBps) : ratePct(r.current.rateBps)}</p>
              <p className="mt-1 text-sm text-muted-foreground">{promoOn ? `New seller promotion. Your regular rate is ${ratePct(r.current.rateBps)} (${tier.name}).` : r.current.source === "custom" ? `Personal agreement${r.current.agreementEndsAt ? ` until ${day(r.current.agreementEndsAt)}` : ""}. Your tier is ${tier.name}.` : `${tier.name} tier, earned with ${usd(r.current.basisCents)} delivered last month.`}</p>
            </> : <>
              <p className="mt-2 text-2xl font-black sm:text-3xl">{promoOn && r.promo ? `${ratePct(r.promo.rateBps)} new seller promotion` : r.weeklyRule ? `${ratePct(r.weeklyRule.baseRateBps)} on your first ${usd(r.weeklyRule.weeklyTierCents).replace(".00", "")} each week, ${ratePct(r.weeklyRule.upperRateBps)} above` : "—"}</p>
              <p className="mt-1 text-sm text-muted-foreground">This is the selling fee charged on your sales today.</p>
            </>}
          </div>
          <div className="rounded-xl border border-gold/40 bg-background/70 p-3 text-center sm:min-w-44">
            <p className="text-xs text-muted-foreground">{r.tiersActive ? "Current tier" : "Your tier when monthly tiers start"}</p>
            <p className="text-2xl font-black text-gold">{tier.name}</p>
            <p className="text-sm font-semibold tabular-nums">{ratePct(tier.rateBps)}</p>
          </div>
        </div>
        {!r.tiersActive && <div className="px-4 pb-4 sm:px-6"><TierStatusNote /></div>}
      </section>

      <section className="pb-panel p-4 sm:p-6" aria-label="Progress toward the next tier">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
          <h3 className="flex items-center gap-2 text-lg font-black"><TrendingUp className="h-5 w-5 text-gold" aria-hidden="true" />{monthName(r.periodStart)}</h3>
          <p className="text-xs text-muted-foreground">{day(r.periodStart, { year: undefined })} – {day(lastDay)} · Eastern Time</p>
        </div>
        <p className="mt-3 text-sm"><b className="tabular-nums">{usd(r.thisMonth.deliveredCents)}</b> in eligible delivered sales this month{progress.next ? <> · <b className="tabular-nums">{usd(progress.neededCents)}</b> more to reach <b className="text-gold">{progress.next.name} ({ratePct(progress.next.rateBps)})</b></> : <> · you have reached the top tier</>}</p>
        <div className="mt-2"><Bar percent={progress.percent} label="Progress toward the next tier" /></div>
        <div className="mt-1 grid grid-cols-2 text-[11px] text-muted-foreground"><span>{projected.name} from {usd(projected.minCents).replace(".00", "")}</span>{progress.next && <span className="text-right">{progress.next.name} at {usd(progress.next.minCents).replace(".00", "")}</span>}</div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Figure label="Projected rate next month" value={ratePct(projected.rateBps)} hint={`${projected.name}, based on deliveries so far. Final on ${day(lastDay, { year: undefined })}.`} />
          <Figure label="Paid sales awaiting delivery" value={usd(r.thisMonth.awaitingDeliveryCents)} hint="These count in the month they are delivered." />
          <Figure label="Selling fees charged this month" value={usd(r.thisMonth.feesChargedCents)} />
          <Figure label="Selling fee savings this month" value={usd(r.thisMonth.savingsCents)} hint="Compared with the Standard 8% on the same sales." />
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Your tier resets on {day(r.periodEnd)}: this month's delivered sales set next month's rate. Shipping, sales tax, cancelled, refunded and disputed orders do not count.</p>
      </section>

      {r.promo && (
        <section className="rounded-2xl border border-primary/40 bg-card p-4 sm:p-6" aria-label="New seller promotion progress" data-testid="seller-promo-progress">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <h3 className="flex items-center gap-2 text-lg font-black"><Gift className="h-5 w-5 text-primary" aria-hidden="true" />New seller promotion · {ratePct(r.promo.rateBps)}</h3>
            <span className="rounded-full bg-primary/15 px-2.5 py-1 text-xs font-bold text-primary">{PROMO_STATUS[r.promo.status] ?? r.promo.status}</span>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">{ratePct(r.promo.rateBps)} selling fee for your first 14 days or {usd(r.promo.capCents).replace(".00", "")} in eligible delivered sales, whichever comes first. A paid order holds its place until it is delivered.</p>
          <div className="mt-3"><Bar percent={Math.min(100, Math.round(((r.promo.deliveredCents + r.promo.awaitingDeliveryCents) / Math.max(1, r.promo.capCents)) * 100))} label="Promotional allowance used" /></div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Figure label="Days remaining" value={r.promo.daysRemaining == null ? "—" : String(r.promo.daysRemaining)} {...(r.promo.expiresAt ? { hint: `Ends ${day(r.promo.expiresAt)}` } : { hint: "Starts when our team activates it." })} />
            <Figure label="Delivered sales" value={usd(r.promo.deliveredCents)} />
            <Figure label="Paid sales awaiting delivery" value={usd(r.promo.awaitingDeliveryCents)} />
            <Figure label="Remaining promotional allowance" value={usd(r.promo.remainingCents)} />
            <Figure label="Promotional savings" value={usd(r.promo.savingsCents)} hint="Regular fee minus the promotional fee on these sales." />
            <Figure label="Rate after the promotion ends" value={r.tiersActive ? ratePct(r.current.rateBps) : r.weeklyRule ? `${ratePct(r.weeklyRule.baseRateBps)} / ${ratePct(r.weeklyRule.upperRateBps)}` : "—"} hint={r.tiersActive ? `${tier.name} tier` : "The current weekly schedule."} />
          </div>
        </section>
      )}

      <section className="pb-panel p-4 sm:p-6" aria-label="Tier history">
        <h3 className="text-lg font-black">Previous months</h3>
        <p className="text-xs text-muted-foreground">Delivered sales in each month and the tier they earn for the month after.</p>
        <ul className="mt-3 divide-y divide-border">
          {[...r.history].reverse().map((m) => (
            <li key={m.monthStart} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 py-2 text-sm">
              <span className="truncate font-semibold">{monthName(m.monthStart)}</span>
              <span className="tabular-nums text-muted-foreground">{usd(m.eligibleCents)}</span>
              <span className="w-28 text-right font-semibold"><span className="text-gold">{tierByKey(m.tier).name}</span> · {ratePct(m.rateBps)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="pb-panel p-4 sm:p-6" aria-label="All seller tiers">
        <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3"><h3 className="text-lg font-black">All tiers</h3><Link to="/seller-tiers" className="text-sm font-bold text-primary hover:underline">Seller Tiers & Benefits</Link></div>
        <SellerTierTable current={tier.key} compact />
        <p className="mt-3 text-xs text-muted-foreground">Selling fee tiers are separate from card processing and from payout timing and holds.</p>
      </section>
    </div>
  );
}
