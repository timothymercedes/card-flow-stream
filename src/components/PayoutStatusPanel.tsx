import { tx, useTxLanguage, memberErrorText } from "@/lib/phase2Text";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Clock, Lock, Wallet, Hourglass, TrendingUp } from "lucide-react";
import { payoutTierFor, releaseRule, DELIVERY_RELEASE_HOURS } from "@/lib/payoutTiers";
import { holdInfo } from "@/lib/payoutHolds";

type Countdown = { order_id: string; title: string | null; release_at: string; amount_cents: number };
type Hold = { order_id: string; title: string | null; reason: string; amount_cents: number };

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

function left(ms: number) {
  if (ms <= 0) return "releasing…";
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return `${h}h ${String(m).padStart(2, "0")}m ${String(sec).padStart(2, "0")}s`;
}

export function PayoutStatusPanel(props: {
  totalCents: number;
  pendingCents: number;
  /** What can be withdrawn now: the one "available" figure, the same as the withdrawal button uses. */
  availableCents: number;
  /** Released earnings before restrictions; shown only to explain a difference. */
  releasedCents?: number;
  lockedCents?: number;
  inFlightCents?: number;
  owedCents?: number;
  /** Standing sales completed without a carrier delivery scan (letter envelopes). They are complete, not carrier-confirmed. */
  untrackedCompleted?: number;
  onHoldCents: number;
  releasePct: number;
  /** The database gives every seller the whole order after delivery (the server's answer, never assumed). */
  fullRelease?: boolean;
  /** Frozen, or the share was set by staff: neither ends by itself, so the "returns automatically" wording must not show. */
  adjusted?: boolean;
  deliveries: number;
  countdowns: Countdown[];
  holds: Hold[];
  onCountdownDone?: () => void;
}) {
  useTxLanguage();
  const now = useNow(props.countdowns.length > 0);
  const tier = payoutTierFor(props.deliveries);
  const rule = releaseRule(props.fullRelease === true, props.releasePct);
  const anyDone = props.countdowns.some((c) => new Date(c.release_at).getTime() <= now);
  const { onCountdownDone } = props;
  useEffect(() => { if (anyDone) onCountdownDone?.(); }, [anyDone, onCountdownDone]);

  return (
    <div className="rounded-xl bg-card p-4" data-testid="payout-status">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat icon={<Wallet className="h-4 w-4" />} label={tx("Total earnings")} value={usd(props.totalCents)} />
        <Stat icon={<Hourglass className="h-4 w-4" />} label={tx("Pending")} value={usd(props.pendingCents)} />
        <Stat icon={<TrendingUp className="h-4 w-4" />} label={tx("Available to withdraw")} value={usd(props.availableCents)} accent />
        <Stat icon={<Lock className="h-4 w-4" />} label={tx("On hold")} value={usd(props.onHoldCents)} />
      </div>

      {(props.releasedCents ?? props.availableCents) > props.availableCents && (
        <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] text-muted-foreground" data-testid="payout-restrictions">
          {tx("Released earnings: {{released}}.", { released: usd(props.releasedCents ?? 0) })}
          {(props.lockedCents ?? 0) > 0 ? ` ${tx("Held for open order issues (a late shipment, refund or dispute): −{{amount}}.", { amount: usd(props.lockedCents ?? 0) })}` : ""}
          {(props.inFlightCents ?? 0) > 0 ? ` ${tx("Withdrawal in progress: −{{amount}}.", { amount: usd(props.inFlightCents ?? 0) })}` : ""}
          {(props.owedCents ?? 0) > 0 ? ` ${tx("Amount owed: −{{amount}}.", { amount: usd(props.owedCents ?? 0) })}` : ""}
          {` ${tx("Available to withdraw: {{amount}}.", { amount: usd(props.availableCents) })}`}
        </p>
      )}
      <p className="mt-3 text-[11px] text-muted-foreground" data-testid="payout-delivery-evidence">
        {tx("Carrier-confirmed deliveries: {{count}}.", { count: props.deliveries })}
        {(props.untrackedCompleted ?? 0) > 0 ? ` ${tx("Completed without tracking (letter envelope): {{count}}. These are complete but are not carrier-confirmed, so they do not count toward delivery milestones.", { count: props.untrackedCompleted ?? 0 })}` : ""}
      </p>

      <p className="mt-3 text-[11px] text-muted-foreground">
        {rule === "full" ? tx("The whole order becomes available {{hours}} hours after the carrier confirms delivery.", { hours: DELIVERY_RELEASE_HOURS })
          : rule === "reduced" && props.adjusted ? tx("{{percent}}% of each order becomes available {{hours}} hours after the carrier confirms delivery. Your share is reduced while your account is under review.", { percent: props.releasePct, hours: DELIVERY_RELEASE_HOURS })
          : rule === "reduced" ? <>{tx("{{percent}}% of each order becomes available {{hours}} hours after the carrier confirms delivery. Your share is reduced temporarily and returns to 100% automatically.", { percent: props.releasePct, hours: DELIVERY_RELEASE_HOURS })} <Link to="/appeals" className="font-semibold text-primary underline">{tx("See the reason or appeal")}</Link></>
          : <>
        {tx("{{tier}} tier · {{percent}}% of each order unlocks {{hours}} hours after the carrier confirms delivery.", { tier: tx(tier.label), percent: props.releasePct, hours: DELIVERY_RELEASE_HOURS })}
        {tier.next
          ? ` ${tx("{{count}} more completed deliveries to reach {{tier}} ({{percent}}%).", { count: tier.remainingToNext, tier: tx(tier.next.label), percent: tier.next.pct })}`
          : ` ${tx("You're at the top tier.")}`}
          </>}
      </p>

      {props.countdowns.length > 0 && (
        <div className="mt-3 space-y-1.5">
          <p className="text-[10px] font-semibold uppercase text-muted-foreground">{tx("Releasing soon")}</p>
          {props.countdowns.map((c) => (
            <div key={c.order_id} className="rounded-lg bg-muted/40 px-3 py-2 text-xs">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                <span className="min-w-0 truncate">{c.title ?? tx("Order")} · {usd(c.amount_cents)}</span>
                <span className="inline-flex shrink-0 items-center gap-1 font-mono text-primary">
                  <Clock className="h-3 w-3" />{left(new Date(c.release_at).getTime() - now)}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{tx("Expected release")}: {new Date(c.release_at).toLocaleString()}</p>
            </div>
          ))}
        </div>
      )}

      {props.holds.length > 0 && (
        <div className="mt-3 space-y-1.5" data-testid="payout-holds">
          <p className="text-[10px] font-semibold uppercase text-muted-foreground">{tx("On hold")}</p>
          {props.holds.map((h) => {
            const info = holdInfo(h.reason);
            return (
              <div key={h.order_id} className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                  <span className="min-w-0 truncate font-semibold">{h.title ?? tx("Order")} · {tx(info.label)}</span>
                  <span className="shrink-0 font-semibold">{usd(h.amount_cents)}</span>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">{tx(info.why)}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground"><span className="font-semibold text-foreground">{tx("Expected release")}:</span> {tx(info.release)}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground"><span className="font-semibold text-foreground">{tx("What you need to do")}:</span> {info.action ? tx(info.action) : tx("Nothing right now. We will contact you if we need anything.")}</p>
              </div>
            );
          })}
        </div>
      )}

      {props.availableCents <= 0 && props.pendingCents > 0 && props.countdowns.length === 0 && props.holds.length === 0 && (
        <p className="mt-3 rounded-lg bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground" data-testid="payout-pending-note">
          {tx("Nothing is available yet because your pending earnings are waiting for the carrier to confirm delivery, or stay pending at your current tier.")}
        </p>
      )}

      <details className="mt-3 rounded-lg bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
        <summary className="cursor-pointer font-semibold text-foreground">{tx("How earnings are released")}</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-4">
          <li>{tx("Earnings from a sale are pending until the carrier confirms delivery.")}</li>
          {rule === "tiers" ? <>
          <li>{tx("{{hours}} hours after that confirmation, {{percent}}% of the order becomes available at your current tier.", { hours: DELIVERY_RELEASE_HOURS, percent: props.releasePct })}</li>
          <li>{tx("The rest stays pending and becomes available as your completed deliveries grow: 10% at the start, 30% from 50 deliveries, 70% from 75 and 95% from 100.")}</li>
          </> : rule === "full"
            ? <li>{tx("{{hours}} hours after that confirmation, the whole order becomes available. You can request a payout at any time.", { hours: DELIVERY_RELEASE_HOURS })}</li>
            : <li>{tx("{{hours}} hours after that confirmation, {{percent}}% of the order becomes available while your account is under review.", { hours: DELIVERY_RELEASE_HOURS, percent: props.releasePct })}</li>}
          <li>{tx("An order with a dispute, a delivery problem or a review stays on hold until that is resolved. A refunded order earns nothing.")}</li>
        </ol>
      </details>
    </div>
  );
}

function Stat({ icon, label, value, accent }: { icon: React.ReactNode; label: string; value: string; accent?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1 text-[10px] uppercase text-muted-foreground">{icon}{label}</p>
      <p className={`truncate text-base font-bold ${accent ? "text-primary" : ""}`}>{value}</p>
    </div>
  );
}
