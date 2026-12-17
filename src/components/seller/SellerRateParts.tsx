import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowUpCircle, Info, ShieldCheck } from "lucide-react";
import { tx } from "@/lib/phase2Text";
import type { MySellingRate } from "@/lib/sellerRate.server";
import { PROTECTION_DAYS, ratePct, tierByKey } from "@/lib/sellerTiers";

export const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const usd0 = (c: number) => `$${Math.round(c / 100).toLocaleString("en-US")}`;
export const day = (s: string, extra: Intl.DateTimeFormatOptions = {}) => new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York", ...extra });
export const dayTime = (s: string) => new Date(s).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York", timeZoneName: "short" });
/** Whole days and hours from `from` to `to`, never negative. */
export function countdown(from: string, to: string): { days: number; hours: number } {
  const ms = Math.max(0, Date.parse(to) - Date.parse(from));
  return { days: Math.floor(ms / 86_400_000), hours: Math.floor((ms % 86_400_000) / 3_600_000) };
}

export function Figure({ label, value, hint }: { label: string; value: string; hint?: string | undefined }) {
  return <div className="min-w-0 rounded-xl border border-border bg-background/60 p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-lg font-black tabular-nums wrap-anywhere sm:text-xl">{value}</p>{hint && <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{hint}</p>}</div>;
}
export function Bar({ percent, label }: { percent: number; label: string }) {
  return <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-3 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-gold" style={{ width: `${percent}%` }} /></div>;
}

/** Says plainly that the figures are a preview while the tiers are not charged. */
export function PreviewNote() {
  return (
    <p role="note" data-testid="tier-preview-note" className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 rounded-lg border border-gold/40 bg-gold/10 p-3 text-sm">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
      <span>{tx("The new seller tiers are not charged yet. These figures show where your delivered sales of the last 90 days would place you; your sales today are still charged under the current schedule.")} <Link to="/info/$slug" params={{ slug: "seller-fees" }} className="font-semibold text-gold underline underline-offset-4">{tx("Seller Fees")}</Link></span>
    </p>
  );
}

/** Personal advance notices: close to the next tier, or about to lose a protected tier. */
export function RateAlerts({ r }: { r: MySellingRate }) {
  if (r.notices.length === 0) return null;
  return (
    <ul className="space-y-2" data-testid="seller-rate-alerts">
      {r.notices.map((n) => {
        const t = tierByKey(n.tier);
        return n.kind === "near_upgrade" ? (
          <li key={n.kind} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 rounded-lg border border-primary/40 bg-primary/10 p-3 text-sm">
            <ArrowUpCircle className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span><b>{tx("You are close to {{tier}}.", { tier: tx(t.name) })}</b> {tx("{{amount}} more in eligible delivered sales unlocks {{rate}} and a new {{days}} days of rate protection.", { amount: usd(n.neededCents), rate: ratePct(t.rateBps), days: PROTECTION_DAYS })}</span>
          </li>
        ) : (
          <li key={n.kind} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
            <span><b>{tx("Your {{tier}} rate protection ends soon.", { tier: tx(t.name) })}</b> {tx("Deliver {{amount}} more in eligible sales before {{date}} to keep {{rate}}.", { amount: usd(n.neededCents), date: n.reviewAt ? dayTime(n.reviewAt) : "—", rate: ratePct(t.rateBps) })}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** The seller's rate, tier, rolling balance, protection and what the next review will see. Used on the Overview and in My Selling Rate. */
export function RateFigures({ r }: { r: MySellingRate }) {
  const tier = tierByKey(r.current.tier), next = r.outlook.nextTier ? tierByKey(r.outlook.nextTier) : null, projected = tierByKey(r.outlook.projectedTier);
  const left = r.current.protectedUntil ? countdown(r.asOf, r.current.protectedUntil) : null;
  return (
    <div className="space-y-4" data-testid="seller-rate-figures">
      <div>
        <p className="text-sm"><b className="tabular-nums">{usd(r.outlook.rollingCents)}</b> {tx("in eligible delivered sales in the last 30 days")}{next ? <> · <b className="tabular-nums">{usd(r.outlook.neededForNextCents)}</b> {tx("more to unlock")} <b className="text-gold">{tx(next.name)} ({ratePct(next.rateBps)})</b></> : <> · {tx("you have reached the top tier")}</>}</p>
        <div className="mt-2"><Bar percent={r.outlook.percentToNext} label={tx("Progress toward the next tier")} /></div>
        <div className="mt-1 grid grid-cols-2 text-[11px] text-muted-foreground"><span>{tx(tier.name)} {tx("from {{amount}}", { amount: usd0(tier.minCents) })}</span>{next && <span className="text-right">{tx(next.name)} {tx("at {{amount}}", { amount: usd0(next.minCents) })}</span>}</div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <Figure label={r.tiersActive ? tx("Current protected selling rate") : tx("Your selling rate under the new tiers")} value={ratePct(r.current.rateBps)} hint={r.current.source === "custom" ? tx("Personal agreement") : undefined} />
        <Figure label={r.tiersActive ? tx("Current seller tier") : tx("Your tier under the new tiers")} value={tx(tier.name)} hint={tier.minCents > 0 ? tx("Earned {{date}}", { date: day(r.current.earnedAt) }) : undefined} />
        <Figure label={tx("Rolling 30-day eligible sales")} value={usd(r.outlook.rollingCents)} hint={tx("Each sale counts for 30 days from its delivery.")} />
        <Figure label={tx("Sales awaiting delivery")} value={usd(r.awaitingDeliveryCents)} hint={tx("Paid and on the way. They count from the day they are delivered.")} />
        <Figure label={tx("Rate protection ends")} value={r.current.protectedUntil ? day(r.current.protectedUntil, { year: undefined }) : "—"}
          hint={left && r.current.protectedUntil ? tx("{{days}} days {{hours}} hours left · {{when}}", { days: left.days, hours: left.hours, when: dayTime(r.current.protectedUntil) }) : tx("Standard has no protection period. You move up the moment you reach the next tier.")} />
        <Figure label={tx("Projected tier at the next review")} value={`${tx(projected.name)} · ${ratePct(r.outlook.projectedRateBps)}`}
          hint={r.outlook.reviewAt ? tx("From sales already delivered: {{amount}} will still count on {{date}}.", { amount: usd(r.outlook.balanceAtReviewCents), date: day(r.outlook.reviewAt, { year: undefined }) }) : tx("No review is scheduled while you are on Standard.")} />
        <Figure label={tx("Sales needed to keep your tier")} value={r.outlook.reviewAt ? usd(r.outlook.neededToKeepCents) : "—"}
          hint={r.outlook.reviewAt ? (r.outlook.neededToKeepCents > 0 ? tx("More eligible delivered sales needed before the review.") : tx("You already qualify: protection will renew for another {{days}} days.", { days: PROTECTION_DAYS })) : undefined} />
        <Figure label={tx("Sales needed to unlock the next tier")} value={next ? usd(r.outlook.neededForNextCents) : "—"} hint={next ? `${tx(next.name)} · ${ratePct(next.rateBps)}` : tx("You are at the top tier.")} />
        <Figure label={tx("Sales expiring in the next 7 days")} value={usd(r.outlook.expiring.in7Cents)} hint={tx("Counted sales that reach 30 days and leave your balance.")} />
        <Figure label={tx("Sales expiring in the next 14 days")} value={usd(r.outlook.expiring.in14Cents)} />
        <Figure label={tx("Sales expiring in the next 30 days")} value={usd(r.outlook.expiring.in30Cents)} />
        <Figure label={tx("Potential selling fee savings")} value={next ? usd(r.outlook.nextTierSavingsCents) : "—"} hint={next ? tx("What {{tier}} would save on the same 30 days of sales.", { tier: tx(next.name) }) : undefined} />
      </div>
      {r.current.protectedUntil && <p className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 text-xs text-muted-foreground"><ShieldCheck className="h-4 w-4 text-gold" aria-hidden="true" /><span>{tx("While your rate is protected, older sales leaving your balance do not raise your selling fee. Reaching a higher tier starts a new {{days}} days.", { days: PROTECTION_DAYS })}</span></p>}
    </div>
  );
}

export const TIER_EVENT_TEXT: Record<string, string> = { start: "Started", upgrade: "Moved up", renewal: "Protection renewed", downgrade: "Moved to the tier your sales earn", protection_removed: "Qualification reviewed" };

/** Complete qualification and rate history, newest first. */
export function RateHistory({ r }: { r: MySellingRate }) {
  return (
    <section className="pb-panel p-4 sm:p-6" aria-label={tx("Qualification and rate history")} data-testid="seller-rate-history">
      <h3 className="text-lg font-black">{tx("Qualification and rate history")}</h3>
      <p className="text-xs text-muted-foreground">{r.tiersActive ? tx("Every tier change and renewal, kept permanently. A change applies to sales made after it; past sales keep the fee they were charged.") : tx("How the new tiers would have applied to your delivered sales of the last 90 days. Nothing here was charged.")}</p>
      {r.history.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">{tx("No tier changes yet.")}</p> : (
        <ul className="mt-3 divide-y divide-border">
          {r.history.map((e) => (
            <li key={`${e.at}-${e.kind}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2 text-sm">
              <span className="min-w-0"><span className="block font-semibold">{tx(TIER_EVENT_TEXT[e.kind] ?? e.kind)}</span><span className="block text-xs text-muted-foreground">{dayTime(e.at)} · {tx("30-day sales {{amount}}", { amount: usd(e.rollingCents) })}{e.protectedUntil ? ` · ${tx("protected until {{date}}", { date: day(e.protectedUntil, { year: undefined }) })}` : ""}</span></span>
              <span className="text-right font-semibold"><span className="text-gold">{tx(tierByKey(e.toTier).name)}</span> · {ratePct(e.toRateBps)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
