import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Area, Bar as ChartBar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Award, CheckCircle2, Circle, LineChart, Rocket, Target, TrendingUp, Users } from "lucide-react";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { getMySellingRate } from "@/lib/sellerRate.functions";
import type { MySellingRate } from "@/lib/sellerRate.server";
import { PROTECTION_DAYS, ratePct, tierByKey, tierRank } from "@/lib/sellerTiers";
import { sellingRateQuery } from "./SellerRatePanel";
import { PreviewNote, RateAlerts, RateFigures, countdown, day, usd, usd0 } from "./SellerRateParts";

const short = (s: string) => new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
const DELIVERY_STEPS = [1, 10, 25, 100, 500, 1000], FOLLOWER_STEPS = [10, 50, 100, 500, 1000, 5000, 10_000];
const nextStep = (steps: number[], have: number) => steps.find((s) => s > have) ?? null;

type Goal = { key: string; title: string; detail: string; percent: number | null };
function goalsFor(r: MySellingRate): Goal[] {
  const out: Goal[] = [], tier = tierByKey(r.current.tier), next = r.outlook.nextTier ? tierByKey(r.outlook.nextTier) : null, g = r.growth;
  if (r.outlook.reviewAt && r.outlook.neededToKeepCents > 0) out.push({ key: "keep", title: tx("Keep {{tier}} ({{rate}})", { tier: tx(tier.name), rate: ratePct(tier.rateBps) }),
    detail: tx("Deliver {{amount}} more in eligible sales before {{date}}.", { amount: usd(r.outlook.neededToKeepCents), date: day(r.outlook.reviewAt, { year: undefined }) }), percent: Math.min(100, Math.floor((r.outlook.balanceAtReviewCents / Math.max(1, tier.minCents)) * 100)) });
  if (next) out.push({ key: "next", title: tx("Unlock {{tier}} ({{rate}})", { tier: tx(next.name), rate: ratePct(next.rateBps) }),
    detail: `${tx("{{amount}} more in eligible delivered sales.", { amount: usd(r.outlook.neededForNextCents) })} ${g.pace.daysToNextTier != null ? tx("About {{days}} days at your current pace.", { days: g.pace.daysToNextTier }) : g.pace.dailyCents > 0 ? tx("Not within 30 days at your current pace.") : ""}`.trim(), percent: r.outlook.percentToNext });
  if (r.awaitingDeliveryCents > 0) out.push({ key: "deliver", title: tx("Get your paid orders delivered"), detail: tx("{{amount}} is paid and on the way. It joins your balance the day it is delivered.", { amount: usd(r.awaitingDeliveryCents) }), percent: null });
  if (g.community) { const step = nextStep(FOLLOWER_STEPS, g.community.followers); if (step) out.push({ key: "followers", title: tx("Reach {{count}} followers", { count: step.toLocaleString("en-US") }), detail: tx("{{count}} more to go.", { count: (step - g.community.followers).toLocaleString("en-US") }), percent: Math.floor((g.community.followers / step) * 100) }); }
  return out;
}

type Badge = { key: string; title: string; earned: boolean };
function badgesFor(r: MySellingRate): Badge[] {
  const g = r.growth, out: Badge[] = [];
  if (g.deliveredOrders != null) for (const n of DELIVERY_STEPS.slice(0, 5)) out.push({ key: `d${n}`, title: n === 1 ? tx("First delivered sale") : tx("{{count}} delivered sales", { count: n }), earned: g.deliveredOrders >= n });
  if (g.community) for (const n of [10, 100, 1000]) out.push({ key: `f${n}`, title: tx("{{count}} followers", { count: n.toLocaleString("en-US") }), earned: g.community.followers >= n });
  // Tier achievements are real only once the tiers are charged.
  if (r.tiersActive) for (const key of ["bronze", "silver", "gold", "platinum", "diamond", "elite"] as const) out.push({ key, title: tx("Reached {{tier}}", { tier: tx(tierByKey(key).name) }), earned: tierRank(g.highestTier) >= tierRank(key) });
  return out;
}

function Card({ icon: Icon, title, children, testId }: { icon: typeof Award; title: string; children: React.ReactNode; testId?: string }) {
  return <section className="pb-panel p-4" aria-label={title} {...(testId ? { "data-testid": testId } : {})}><h3 className="flex items-center gap-2 text-base font-black"><Icon className="h-4 w-4 text-gold" aria-hidden="true" />{title}</h3><div className="mt-3">{children}</div></section>;
}

/** Sales graph: daily eligible deliveries, the rolling 30-day balance, and how the balance falls if nothing more is delivered. */
function GrowthChart({ r }: { r: MySellingRate }) {
  const [range, setRange] = useState<30 | 60>(30), [future, setFuture] = useState(true);
  const tier = tierByKey(r.current.tier), next = r.outlook.nextTier ? tierByKey(r.outlook.nextTier) : null;
  const data = useMemo(() => {
    const past = r.growth.series.slice(-range).map((p, i, all) => ({ label: short(p.day), delivered: p.deliveredCents / 100, balance: p.balanceCents / 100, projected: i === all.length - 1 ? p.balanceCents / 100 : null as number | null }));
    return future ? [...past, ...r.growth.projection.map((p) => ({ label: short(p.day), delivered: null as number | null, balance: null as number | null, projected: p.balanceCents / 100 }))] : past;
  }, [r, range, future]);
  const pill = (on: boolean) => `min-h-9 rounded-full px-3 text-xs font-bold ${on ? "bg-gold text-gold-foreground" : "bg-muted text-muted-foreground"}`;
  return (
    <Card icon={LineChart} title={tx("Sales and qualifying balance")} testId="seller-growth-chart">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button type="button" data-inspection-safe aria-pressed={range === 30} className={pill(range === 30)} onClick={() => setRange(30)}>{tx("30 days")}</button>
        <button type="button" data-inspection-safe aria-pressed={range === 60} className={pill(range === 60)} onClick={() => setRange(60)}>{tx("60 days")}</button>
        <button type="button" data-inspection-safe aria-pressed={future} className={pill(future)} onClick={() => setFuture((v) => !v)}>{tx("Next 30 days")}</button>
      </div>
      <div className="h-64 w-full" role="img" aria-label={tx("Daily eligible deliveries and your rolling 30-day balance, with the balance over the next 30 days if nothing more is delivered")}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} interval="preserveStartEnd" minTickGap={28} />
            <YAxis width={52} tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} tickFormatter={(v: number) => (v >= 1000 ? `$${Math.round(v / 100) / 10}k` : `$${v}`)} />
            <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} labelStyle={{ color: "var(--foreground)" }}
              formatter={(value: unknown, name: unknown) => [`$${Number(value).toLocaleString("en-US", { maximumFractionDigits: 2 })}`, name === "delivered" ? tx("Delivered that day") : name === "balance" ? tx("30-day balance") : tx("If nothing more is delivered")] as [string, string]} />
            <ChartBar dataKey="delivered" fill="var(--primary)" opacity={0.55} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            <Area type="monotone" dataKey="balance" stroke="var(--gold)" fill="var(--gold)" fillOpacity={0.15} strokeWidth={2} isAnimationActive={false} connectNulls={false} />
            <Line type="monotone" dataKey="projected" stroke="var(--gold)" strokeDasharray="5 4" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls={false} />
            {tier.minCents > 0 && <ReferenceLine y={tier.minCents / 100} stroke="var(--muted-foreground)" strokeDasharray="2 4" label={{ value: tx(tier.name), position: "insideTopLeft", fontSize: 10, fill: "var(--muted-foreground)" }} />}
            {next && <ReferenceLine y={next.minCents / 100} stroke="var(--gold)" strokeDasharray="2 4" label={{ value: tx(next.name), position: "insideTopLeft", fontSize: 10, fill: "var(--gold)" }} />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{tx("Bars: eligible sales delivered each day. Solid line: your rolling 30-day balance. Dashed line: the balance as counted sales reach 30 days, if nothing more is delivered.")}</p>
    </Card>
  );
}

/**
 * Seller Growth Dashboard, part of the Seller Hub Overview for every approved seller. Every figure comes from the
 * seller's own saved orders, followers and promotion records; when they cannot be read it says so and shows no number.
 */
export function SellerGrowthDashboard({ onOpenRate }: { onOpenRate: () => void }) {
  useTxLanguage();
  const load = useServerFn(getMySellingRate);
  const q = useQuery({ ...sellingRateQuery, queryFn: () => load() });
  if (q.isLoading) return <div className="mb-4 h-72 animate-pulse rounded-2xl bg-card" aria-label={tx("Loading your growth dashboard")} />;
  if (q.isError || !q.data?.ok) return <div role="alert" className="pb-panel mb-4 p-4 text-sm">{tx("Your growth dashboard could not be loaded right now.")} <button type="button" data-inspection-safe className="font-semibold text-primary underline" onClick={() => void q.refetch()}>{tx("Try again")}</button></div>;
  const r = q.data.rate, tier = tierByKey(r.current.tier), g = r.growth, goals = goalsFor(r), badges = badgesFor(r);
  const left = r.current.protectedUntil ? countdown(r.asOf, r.current.protectedUntil) : null, paceTier = tierByKey(g.pace.tier);
  const change = g.community ? g.community.new30 - g.community.previous30 : 0;
  return (
    <div className="mb-4 space-y-4" data-testid="seller-growth-dashboard">
      <section className="overflow-hidden rounded-2xl border border-gold/40 bg-card">
        <div className="grid gap-3 bg-linear-to-r from-gold/15 to-transparent p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-gold"><TrendingUp className="h-4 w-4" aria-hidden="true" />{tx("Seller Growth Dashboard")}</p>
            <p className="mt-1 text-2xl font-black"><span className="text-gold">{tx(tier.name)}</span> · <span className="tabular-nums">{ratePct(r.current.rateBps)}</span></p>
            <p className="text-sm text-muted-foreground">{left && r.current.protectedUntil ? tx("Rate protected for {{days}} days {{hours}} hours, until {{date}}.", { days: left.days, hours: left.hours, date: day(r.current.protectedUntil) }) : tx("Reach the next tier to lock in a lower rate for {{days}} days.", { days: PROTECTION_DAYS })}</p>
          </div>
          <button type="button" data-inspection-safe onClick={onOpenRate} className="min-h-11 rounded-lg bg-gold px-4 text-sm font-bold text-gold-foreground">{tx("My Selling Rate")}</button>
        </div>
        {!r.tiersActive && <div className="px-4 pb-4"><PreviewNote /></div>}
      </section>

      <RateAlerts r={r} />
      <section className="pb-panel p-4" aria-label={tx("Tier progress and rate protection")}><RateFigures r={r} /></section>
      <GrowthChart r={r} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card icon={Rocket} title={tx("Sales forecast")} testId="seller-forecast">
          {g.pace.dailyCents > 0 ? <>
            <p className="text-sm">{tx("Over the last 14 days you delivered about {{daily}} a day in eligible sales.", { daily: usd(g.pace.dailyCents) })}</p>
            <p className="mt-2 text-sm">{tx("At that pace your 30-day balance would settle near {{amount}}:", { amount: usd0(g.pace.balanceIn30DaysCents) })} <b className="text-gold">{tx(paceTier.name)} · {ratePct(paceTier.rateBps)}</b></p>
            {r.outlook.nextTier && <p className="mt-2 text-sm text-muted-foreground">{g.pace.daysToNextTier != null ? tx("{{tier}} in about {{days}} days at this pace.", { tier: tx(tierByKey(r.outlook.nextTier).name), days: g.pace.daysToNextTier }) : tx("At this pace you would not reach {{tier}} in the next 30 days.", { tier: tx(tierByKey(r.outlook.nextTier).name) })}</p>}
          </> : <p className="text-sm text-muted-foreground">{tx("No eligible sales were delivered in the last 14 days, so there is no pace to forecast from yet.")}</p>}
          <p className="mt-3 text-xs text-muted-foreground">{tx("A forecast is an estimate from your own recent deliveries, not a promise of sales or of a tier.")}</p>
        </Card>
        <Card icon={Target} title={tx("Your goals")} testId="seller-goals">
          {goals.length === 0 ? <p className="text-sm text-muted-foreground">{tx("You are at the top tier and fully qualified. Keep delivering to renew your protection.")}</p> : (
            <ul className="space-y-3">{goals.map((goal) => <li key={goal.key}><p className="text-sm font-semibold">{goal.title}</p><p className="text-xs text-muted-foreground">{goal.detail}</p>{goal.percent != null && <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={goal.title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={goal.percent}><div className="h-full rounded-full bg-gold" style={{ width: `${goal.percent}%` }} /></div>}</li>)}</ul>
          )}
        </Card>
        <Card icon={Users} title={tx("Community growth")} testId="seller-community">
          {g.community ? <>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-muted p-2"><p className="text-xl font-black tabular-nums">{g.community.followers.toLocaleString("en-US")}</p><p className="text-[11px] text-muted-foreground">{tx("Followers")}</p></div>
              <div className="rounded-lg bg-muted p-2"><p className="text-xl font-black tabular-nums">+{g.community.new30.toLocaleString("en-US")}</p><p className="text-[11px] text-muted-foreground">{tx("New in the last 30 days")}</p></div>
              <div className="rounded-lg bg-muted p-2"><p className="text-xl font-black tabular-nums">+{g.community.previous30.toLocaleString("en-US")}</p><p className="text-[11px] text-muted-foreground">{tx("The 30 days before")}</p></div>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{change > 0 ? tx("{{count}} more new followers than in the 30 days before.", { count: change }) : change < 0 ? tx("{{count}} fewer new followers than in the 30 days before.", { count: -change }) : tx("The same number of new followers as in the 30 days before.")}</p>
          </> : <p className="text-sm text-muted-foreground">{tx("Follower figures could not be loaded right now.")}</p>}
        </Card>
        <Card icon={Award} title={tx("Achievements")} testId="seller-achievements">
          {badges.length === 0 ? <p className="text-sm text-muted-foreground">{tx("Achievements could not be loaded right now.")}</p> : (
            <ul className="grid grid-cols-2 gap-2">{badges.map((b) => <li key={b.key} className={`grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 rounded-lg border p-2 text-xs ${b.earned ? "border-gold/50 bg-gold/10 font-semibold" : "border-border text-muted-foreground"}`}>{b.earned ? <CheckCircle2 className="h-4 w-4 text-gold" aria-hidden="true" /> : <Circle className="h-4 w-4" aria-hidden="true" />}<span>{b.title}<span className="sr-only"> — {b.earned ? tx("earned") : tx("not earned yet")}</span></span></li>)}</ul>
          )}
        </Card>
      </div>
    </div>
  );
}
