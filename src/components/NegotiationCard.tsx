import { StorageImage } from '@/components/StorageMedia';
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, CheckCircle2, Clock, Hourglass } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getAcceptedOfferSummary, getOfferHistory } from "@/lib/listingCounter.functions";
import { BUYER_COUNTER_LIMIT, NEGOTIATION_MINUTES, negotiationFacts, timeLeft, type Negotiation } from "@/lib/listingCounter";
import { OFFER_PAY_WINDOW_MINUTES } from "@/lib/acceptedOfferRelease";
import { tx } from "@/lib/phase2Text";

const money = (c: number | null | undefined) => (c == null ? "—" : `$${(c / 100).toFixed(2)}`);

/**
 * A real countdown to a stored deadline with a bar that empties as the time runs out. The deadline comes from
 * the database, so refreshing, another device or reopening the page never changes it.
 */
export function TimeBar({ deadline, start, label, onExpire, testId = "time-bar" }: { deadline: string | null | undefined; /** When the window began; without it the bar is left out and only the time shows. */ start?: string | null | undefined; label: string; onExpire?: () => void; testId?: string }) {
  const [now, setNow] = useState<number | null>(null);
  const fired = useRef(false);
  useEffect(() => { fired.current = false; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [deadline]);
  const left = now == null ? null : timeLeft(deadline, start, now);
  useEffect(() => { if (left && left.leftMs <= 0 && Number.isFinite(Date.parse(deadline ?? "")) && !fired.current) { fired.current = true; onExpire?.(); } }, [left?.leftMs, deadline, onExpire, left]);
  const pct = left ? Math.round(left.fraction * 100) : 0;
  const tone = !left || left.leftMs <= 0 ? "bg-destructive" : pct > 50 ? "bg-primary" : pct > 20 ? "bg-warning" : "bg-destructive";
  return (
    <div data-testid={testId}>
      <p className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2 text-xs">
        <span className="flex min-w-0 items-center gap-1 text-muted-foreground"><Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{label}</span></span>
        <span className="text-base font-black tabular-nums" data-testid={`${testId}-left`}>{left ? tx(left.label) : "…"}</span>
      </p>
      {start && <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="mt-1 h-2 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full transition-[width] duration-1000 ease-linear ${tone}`} style={{ width: `${pct}%` }} /></div>}
    </div>
  );
}

type Party = { username: string | null; avatar: string | null };
function PartyChip({ role, p }: { role: string; p: Party | undefined }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="block h-8 w-8 shrink-0 overflow-hidden rounded-full bg-muted ring-1 ring-border">
        {p?.avatar ? <StorageImage src={p.avatar} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-xs font-bold">{(p?.username ?? "?")[0]?.toUpperCase()}</span>}
      </span>
      <span className="min-w-0"><span className="block text-[10px] uppercase tracking-wide text-muted-foreground">{role}</span><span className="block truncate text-xs font-bold">{p?.username ? `@${p.username}` : "—"}</span></span>
    </span>
  );
}

/** The permanent record of one offer plus both members' public names and pictures. Shared by every screen that shows the offer. */
function useNegotiation(offerId: string, version: string) {
  const load = useServerFn(getOfferHistory);
  const history = useQuery({ queryKey: ["offer-negotiation", offerId, version], staleTime: 15_000, queryFn: () => load({ data: { offerId } }) });
  const ids = history.data?.buyerId && history.data.sellerId ? [history.data.buyerId, history.data.sellerId] : [];
  const people = useQuery({
    queryKey: ["offer-parties", ids.join(",")], enabled: ids.length === 2, staleTime: 300_000,
    queryFn: async () => {
      const { data } = await supabase.rpc("public_profiles_by_ids", { _ids: ids });
      return Object.fromEntries(((data ?? []) as Array<{ id: string; username: string | null; avatar_url: string | null }>).map((r) => [r.id, { username: r.username, avatar: r.avatar_url } as Party]));
    },
  });
  return { facts: history.data?.available ? negotiationFacts(history.data.entries) : null, buyer: people.data?.[history.data?.buyerId ?? ""], seller: people.data?.[history.data?.sellerId ?? ""] };
}

/**
 * One open Marketplace negotiation, the same on every screen: who is involved, the asking price, the buyer's
 * original offer, the latest price on the table, whose turn it is, the counteroffers the buyer has left and the
 * time left. It only shows what the database holds; the buttons passed in still go through the reviewed steps.
 */
export function NegotiationCard({ offerId, viewer, status, listedCents, offeredCents, counterCents, deadline, version, onExpire, actions }: {
  offerId: string; viewer: "buyer" | "seller"; status: "pending" | "countered";
  listedCents: number | null; /** The buyer's latest price. */ offeredCents: number | null; /** The seller's latest price, while it waits for the buyer. */ counterCents: number | null;
  deadline: string | null; /** Changes whenever the offer changes, so the record is read again. */ version: string; onExpire?: () => void;
  actions?: (facts: Negotiation | null) => ReactNode;
}) {
  const { facts, buyer, seller } = useNegotiation(offerId, version);
  const waitingOn = status === "countered" ? "buyer" : "seller";
  const yourTurn = waitingOn === viewer;
  const other = viewer === "buyer" ? seller : buyer;
  const latest = status === "countered" ? counterCents : offeredCents;
  const outOfCounters = !!facts?.started && facts.countersLeft === 0;
  return (
    <div data-testid="negotiation-card" data-turn={yourTurn ? "yours" : "theirs"} className="mt-2 space-y-3 rounded-xl border border-border bg-background/50 p-3">
      <p className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold ring-1 ${yourTurn ? "bg-gold/15 text-gold ring-gold/30" : "bg-muted text-muted-foreground ring-border"}`} data-testid="negotiation-turn">
        {yourTurn ? <ArrowLeftRight className="h-4 w-4 shrink-0" aria-hidden="true" /> : <Hourglass className="h-4 w-4 shrink-0" aria-hidden="true" />}
        <span className="min-w-0">{yourTurn
          ? (viewer === "buyer" && outOfCounters ? tx("Your turn — accept or decline the seller's price") : tx("Your turn — accept, counteroffer or decline"))
          : `${tx("Waiting for")} ${other?.username ? `@${other.username}` : viewer === "buyer" ? tx("the seller") : tx("the buyer")}`}</span>
      </p>
      <div className="grid grid-cols-2 gap-3"><PartyChip role={tx("Buyer")} p={buyer} /><PartyChip role={tx("Seller")} p={seller} /></div>
      <dl className="grid grid-cols-3 gap-2 text-xs">
        <div><dt className="text-muted-foreground">{tx("Asking price")}</dt><dd className="font-semibold tabular-nums">{money(listedCents)}</dd></div>
        <div><dt className="text-muted-foreground">{tx("Original offer")}</dt><dd className="font-semibold tabular-nums" data-testid="negotiation-original">{money(facts?.originalCents ?? (facts?.started ? null : offeredCents))}</dd></div>
        <div><dt className="text-muted-foreground">{status === "countered" ? tx("Seller's latest price") : tx("Buyer's latest price")}</dt><dd className="text-base font-black tabular-nums text-primary" data-testid="negotiation-latest">{money(latest)}</dd></div>
      </dl>
      <TimeBar deadline={deadline} start={facts?.started ? facts.startedAt : facts?.offeredAt} {...(onExpire ? { onExpire } : {})} testId="negotiation-time"
        label={facts?.started ? tx("Time left to agree") : viewer === "seller" ? tx("Answer within") : tx("Seller answers within")} />
      <p className="flex flex-wrap items-center gap-2 text-xs" data-testid="negotiation-allowance">
        {facts?.started ? (
          <>
            <span className="flex gap-1" aria-hidden="true">{Array.from({ length: BUYER_COUNTER_LIMIT }, (_, i) => <span key={i} className={`h-2.5 w-2.5 rounded-full ${i < facts.countersLeft ? "bg-primary" : "bg-muted ring-1 ring-border"}`} />)}</span>
            <span className="font-semibold">{tx("Buyer counteroffers left")}: <span className="tabular-nums">{facts.countersLeft}</span> {tx("of")} {BUYER_COUNTER_LIMIT}</span>
            <span className="text-muted-foreground">{tx("The {{minutes}}-minute time never restarts.", { minutes: NEGOTIATION_MINUTES })}</span>
          </>
        ) : <span className="text-muted-foreground">{tx("If the seller counteroffers, one {{minutes}}-minute window starts and the buyer gets {{count}} counteroffers.", { minutes: NEGOTIATION_MINUTES, count: BUYER_COUNTER_LIMIT })}</span>}
      </p>
      {actions?.(facts)}
    </div>
  );
}

/**
 * An accepted offer waiting for payment. The buyer sees what they will pay and how long is left; the seller
 * sees that the item is reserved, not sold. The time comes from when the item was held, never from this screen.
 */
export function AcceptedOfferCard({ viewer, offerId, listedCents, agreedCents, payBy, onExpire, children, showTotal = true }: {
  viewer: "buyer" | "seller"; offerId: string | null; listedCents: number | null; agreedCents: number | null; payBy: string | null; onExpire?: () => void; children?: ReactNode;
  /** The cart lists the full total itself, so it leaves this card's own breakdown out. */ showTotal?: boolean;
}) {
  const load = useServerFn(getAcceptedOfferSummary);
  const summary = useQuery({ queryKey: ["accepted-offer-summary", offerId], enabled: viewer === "buyer" && !!offerId && showTotal, staleTime: 30_000, queryFn: () => load({ data: { offerId: offerId! } }) });
  const start = payBy ? new Date(Date.parse(payBy) - OFFER_PAY_WINDOW_MINUTES * 60_000).toISOString() : null;
  const s = summary.data?.ready ? summary.data : null;
  const savedCents = listedCents != null && agreedCents != null && listedCents > agreedCents ? listedCents - agreedCents : null;
  return (
    <div data-testid="accepted-offer-card" className="mt-2 space-y-3 rounded-xl border border-primary/40 bg-primary/5 p-3">
      <p className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold ring-1 ${viewer === "buyer" ? "bg-primary/15 text-primary ring-primary/30" : "bg-warning/15 text-warning ring-warning/30"}`} data-testid="accepted-offer-status">
        {viewer === "buyer" ? <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" /> : <Hourglass className="h-4 w-4 shrink-0" aria-hidden="true" />}
        <span className="min-w-0">{viewer === "buyer" ? tx("Offer accepted — the item is reserved for you") : tx("Awaiting payment — reserved for the buyer, not sold yet")}</span>
      </p>
      <dl className={`grid gap-2 text-xs ${savedCents ? "grid-cols-3" : "grid-cols-2"}`}>
        <div><dt className="text-muted-foreground">{tx("Asking price")}</dt><dd className={`font-semibold tabular-nums ${savedCents ? "line-through" : ""}`}>{money(listedCents)}</dd></div>
        <div><dt className="text-muted-foreground">{tx("Agreed price")}</dt><dd className="text-base font-black tabular-nums text-primary" data-testid="accepted-offer-price">{money(agreedCents)}</dd></div>
        {savedCents ? <div><dt className="text-muted-foreground">{viewer === "buyer" ? tx("You save") : tx("Buyer saves")}</dt><dd className="font-bold tabular-nums text-success" data-testid="accepted-offer-savings">{money(savedCents)}</dd></div> : null}
      </dl>
      {viewer === "buyer" && showTotal && (
        <dl className="space-y-1 rounded-lg bg-background/60 p-2.5 text-xs" data-testid="accepted-offer-total">
          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">{tx("Item")}</dt><dd className="tabular-nums">{money(s ? s.itemCents : agreedCents)}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">{tx("Shipping")}</dt><dd className="tabular-nums">{s ? money(s.shippingCents) : tx("Shown in your cart")}</dd></div>
          {s && s.feeCents > 0 && <div className="flex justify-between gap-2"><dt className="text-muted-foreground">{tx("Platform fee")}</dt><dd className="tabular-nums">{money(s.feeCents)}</dd></div>}
          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">{tx("Sales tax")}</dt><dd className="tabular-nums">{s ? (s.taxCents == null ? tx("Add address") : money(s.taxCents)) : tx("Shown in your cart")}</dd></div>
          {s && <div className="flex justify-between gap-2 border-t border-border pt-1 font-bold"><dt>{tx("Estimated total")}</dt><dd className="tabular-nums">{money(s.totalCents)}</dd></div>}
          <p className="pt-1 text-[11px] text-muted-foreground">{tx("Every part of the total, including any processing charge that applies, is listed in your cart before you pay.")}</p>
        </dl>
      )}
      {payBy && <TimeBar deadline={payBy} start={start} label={viewer === "buyer" ? tx("Time left to pay") : tx("Buyer's time left to pay")} {...(onExpire ? { onExpire } : {})} testId="payment-time" />}
      <p className="text-[11px] text-muted-foreground">{viewer === "buyer"
        ? tx("If you do not pay in time, the reservation ends, you are not charged and the item goes back on sale.")
        : tx("The listing is paused for other buyers while it is reserved. If the buyer does not pay in time, it goes back on sale at its original price.")}</p>
      {children}
    </div>
  );
}
