// Owner Finance → Shipping Reserve. Every figure comes from the Owner's shipping records; nothing is estimated,
// and a figure that cannot be read shows a dash. Separate from the Company Protection Reserve.
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { ScrollStrip } from "@/components/ScrollStrip";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download, FileText, Landmark, Search, ShieldCheck, TriangleAlert, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getShippingReserveFn, requestShippingReserveWithdrawalFn, setShippingReserveWithdrawalsFn } from "@/lib/shippingReserve.functions";
import { downloadCsvRows, saveBlob } from "@/lib/csvDownload";
import {
  RESERVE_SECTIONS, entryBalanced, entryStatus, reserveCsvRows, reserveIndicators, reserveMoney as money, reserveProof, reserveSeries, searchEntries, sectionEntries, sellerOwesCents, withdrawalProblem,
  type ReserveBucket, type ReserveEntry, type ReserveSection, type ShippingReserveData,
} from "@/lib/shippingReserve";

type Tone = "in" | "out" | "gold" | "plain";
const TONE: Record<Tone, string> = { in: "text-money-in", out: "text-destructive", gold: "text-gold", plain: "text-foreground" };
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const stamp = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const PRESETS: [string, number | null][] = [["30 days", 30], ["90 days", 90], ["1 year", 365], ["All time", null]];
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

function Figure({ n, label, cents, tone = "plain", hint }: { n?: number; label: string; cents: number | null; tone?: Tone; hint?: ReactNode }) {
  return (
    <div className="pb-panel min-w-0 p-3 sm:p-4">
      <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted-foreground">{n != null && <span className="mr-1 text-gold">{n}.</span>}{label}</p>
      <p className={`mt-1.5 text-xl font-black tabular-nums sm:text-2xl ${cents == null ? "text-muted-foreground" : TONE[tone]}`} aria-label={cents == null ? `${label} unavailable` : undefined}>{cents == null ? "—" : money(cents)}</p>
      {hint && <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{hint}</p>}
    </div>
  );
}
function Block({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="pb-panel min-w-0">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-border/70 px-3 py-2.5 sm:px-4"><h3 className="truncate text-sm font-extrabold">{title}</h3>{right}</div>
      <div className="p-3 sm:p-4">{children}</div>
    </section>
  );
}
function Line2({ k, v, tone = "plain", bold, note }: { k: string; v: string; tone?: Tone; bold?: boolean; note?: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-b border-border/40 py-1.5 text-xs last:border-b-0">
      <dt className="min-w-0 text-muted-foreground">{k}{note && <span className="block text-[11px] opacity-80">{note}</span>}</dt>
      <dd className={`tabular-nums ${bold ? "font-extrabold" : "font-semibold"} ${TONE[tone]}`}>{v}</dd>
    </div>
  );
}

type Col = { h: string; cell: (e: ReserveEntry) => ReactNode; right?: boolean };
const c = (h: string, pick: (e: ReserveEntry) => number, tone: Tone = "plain"): Col => ({ h, right: true, cell: (e) => { const v = pick(e); return <span className={v === 0 ? "text-muted-foreground" : TONE[tone]}>{v === 0 ? "—" : money(v)}</span>; } });
const COLS: Record<string, Col[]> = {
  overview: [c("Collected", (e) => e.collectedCents, "in"), c("Label cost", (e) => e.labelCostCents, "out"), c("Surplus", (e) => Math.max(e.earnedCents, 0), "in"), c("Seller owes", sellerOwesCents, "gold")],
  collections: [c("Shipping collected", (e) => e.collectedCents, "in"), { h: "Division", cell: (e) => (e.division === "live" ? "Live" : "Marketplace") }],
  expenses: [c("Label purchase", (e) => e.purchaseCents, "out"), c("Carrier adjustments", (e) => e.adjustmentsCents, "out"), c("Carrier refunds", (e) => e.labelRefundsCents, "in"), c("Final label cost", (e) => e.labelCostCents, "out"), c("PullBid Live's own expense", (e) => e.platformExpenseCents, "out")],
  surplus: [c("Collected", (e) => e.collectedCents, "in"), c("Label cost", (e) => e.labelCostCents, "out"), c("Surplus earned", (e) => Math.max(e.earnedCents, 0), "in"), c("Waiting to ship", (e) => e.pendingCents, "gold")],
  shortfalls: [c("Shortfall", (e) => e.shortfallCents, "out"), c("Seller's share", (e) => e.sellerShortfallCents), c("Under review", (e) => e.reviewCents, "gold"), c("Held", (e) => e.heldCents, "gold"), c("Recovered", (e) => e.recoveredCents, "in"), c("Still owed", sellerOwesCents, "gold")],
  corrections: [c("Returned to seller", (e) => e.returnedCents, "out"), c("Held amount released", (e) => e.holdReleasedCents, "out"), c("Carrier adjustments", (e) => e.adjustmentsCents, "out"), c("Carrier refunds", (e) => e.labelRefundsCents, "in"), c("PullBid Live pays", (e) => e.platformExpenseCents, "out")],
  reconciliation: [c("Cash on the order", (e) => e.collectedCents - e.labelCostCents + e.recoveredCents), c("Earned", (e) => e.earnedCents, "in"), c("Label money still out", (e) => e.outstandingCents, "gold"), c("Not yet recognised", (e) => e.unrecognisedCents), { h: "Check", cell: (e) => (entryBalanced(e) ? "Balanced" : <span className="font-bold text-destructive">Does not balance</span>) }],
};

function EntryTable({ rows, cols, onOpen, empty }: { rows: ReserveEntry[]; cols: Col[]; onOpen: (e: ReserveEntry) => void; empty: string }) {
  const [shown, setShown] = useState(100);
  if (rows.length === 0) return <p className="py-3 text-xs text-muted-foreground">{empty}</p>;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-xs">
          <thead className="text-left text-muted-foreground"><tr><th className="py-1.5 pr-2 font-semibold">Date</th><th className="pr-2 font-semibold">Order</th><th className="pr-2 font-semibold">Seller</th><th className="pr-2 font-semibold">Status</th>{cols.map((col) => <th key={col.h} className={`pr-2 font-semibold ${col.right ? "text-right" : ""}`}>{col.h}</th>)}</tr></thead>
          <tbody>
            {rows.slice(0, shown).map((e) => (
              <tr key={`${e.orderId}-${e.environment}`} className="border-t border-border/40 hover:bg-muted/40">
                <td className="whitespace-nowrap py-1.5 pr-2">{day(e.firstLabelAt)}</td>
                <td className="pr-2"><button type="button" onClick={() => onOpen(e)} className="font-bold text-gold underline-offset-2 hover:underline" aria-label={`Open order ${e.orderNumber ?? e.orderId}`}>{e.orderNumber ?? e.orderId.slice(0, 8)}</button></td>
                <td className="max-w-[14ch] truncate pr-2">{e.sellerName ? `@${e.sellerName}` : e.sellerId.slice(0, 8)}</td>
                <td className="whitespace-nowrap pr-2">{entryStatus(e)}</td>
                {cols.map((col) => <td key={col.h} className={`pr-2 tabular-nums ${col.right ? "text-right" : ""}`}>{col.cell(e)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > shown && <Button variant="outline" size="sm" className="mt-3" onClick={() => setShown((s) => s + 200)}>Show more ({rows.length - shown} left)</Button>}
    </>
  );
}

const SERIES = { collected: ["Collected", "var(--money-in)"], expenses: ["Label costs", "var(--destructive)"], surplus: ["Surplus", "var(--gold)"], outstanding: ["Still owed", "var(--gold)"], recovered: ["Recovered", "var(--money-in)"], disputed: ["Disputed", "var(--destructive)"] } as const;
type SeriesKey = keyof typeof SERIES;
function ReserveChart({ title, entries, keys, lineKey }: { title: string; entries: ReserveEntry[]; keys: SeriesKey[]; lineKey?: SeriesKey }) {
  const [bucket, setBucket] = useState<ReserveBucket>("week");
  const [off, setOff] = useState<SeriesKey[]>([]);
  const points = useMemo(() => reserveSeries(entries, bucket), [entries, bucket]);
  return (
    <Block title={title} right={<div className="flex gap-1">{(["day", "week", "month"] as ReserveBucket[]).map((b) => <button key={b} type="button" aria-pressed={bucket === b} onClick={() => setBucket(b)} className={`rounded-full px-2.5 py-1 text-[11px] font-bold capitalize ${bucket === b ? "bg-gold text-gold-foreground" : "bg-muted text-muted-foreground"}`}>{b}</button>)}</div>}>
      {points.length === 0 ? <p className="py-6 text-center text-xs text-muted-foreground">No shipping records in this period.</p> : (
        <>
          <div className="mb-2 flex flex-wrap gap-1.5">{keys.map((key) => <button key={key} type="button" aria-pressed={!off.includes(key)} onClick={() => setOff((o) => (o.includes(key) ? o.filter((x) => x !== key) : [...o, key]))} className={`inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[11px] font-semibold ${off.includes(key) ? "opacity-40" : ""}`}><span className="h-2 w-2 rounded-full" style={{ background: SERIES[key][1] }} />{SERIES[key][0]}</button>)}</div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={points} margin={{ top: 4, right: 4, left: -8, bottom: 0 }}>
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} tickFormatter={(v: number) => `$${v}`} />
                <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.4 }} contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} labelStyle={{ color: "var(--foreground)" }} formatter={(v: number, name: string) => [money(Math.round(v * 100)), name]} />
                {keys.filter((key) => !off.includes(key)).map((key) => key === lineKey
                  ? <Line key={key} type="monotone" dataKey={key} name={SERIES[key][0]} stroke={SERIES[key][1]} strokeWidth={2} dot={false} />
                  : <Bar key={key} dataKey={key} name={SERIES[key][0]} fill={SERIES[key][1]} radius={[3, 3, 0, 0]} maxBarSize={28} />)}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </Block>
  );
}

export type ReserveViewProps = {
  data: ShippingReserveData | null | undefined; failed?: boolean; from: string; to: string; onRange: (from: string, to: string) => void;
  tools?: ReactNode; onSwitch?: (enabled: boolean) => Promise<void>; onWithdraw?: (input: { amountCents: number; destination: "platform_bank" | "owner_personal"; notes: string | null }) => Promise<void>;
};

/** The whole dashboard from one set of records. `data` undefined = loading, null = not the Owner. */
export function ShippingReserveView({ data, failed, from, to, onRange, tools, onSwitch, onWithdraw }: ReserveViewProps) {
  const [section, setSection] = useState<ReserveSection>("overview");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<ReserveEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState(""), [dest, setDest] = useState<"platform_bank" | "owner_personal">("platform_bank"), [notes, setNotes] = useState("");
  const d = data && data.installed ? data : null;
  const k = d ? reserveIndicators(d.entries, d.position) : null, proof = d ? reserveProof(d.entries, d.position) : null;
  const found = useMemo(() => (d ? searchEntries(d.entries, q) : []), [d, q]);
  const rows = sectionEntries(section, found);
  const rangeLabel = from || to ? `${from || "the beginning"} to ${to || "today"}` : "All time";
  const v = (pick: (x: NonNullable<typeof k>) => number) => (k ? pick(k) : null);
  const amountCents = Math.round(Number(amount) * 100);
  const problem = d ? (amount === "" ? "Enter an amount." : withdrawalProblem(amountCents, d.position)) : "Not available yet.";
  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } finally { setBusy(false); } };
  const exportPdf = () => run(async () => {
    if (!d) return;
    try { const { buildShippingReservePdf } = await import("@/lib/shippingReservePdf"); saveBlob(`shipping-reserve-${isoDay(new Date())}.pdf`, await buildShippingReservePdf({ entries: found, position: d.position, rangeLabel, generatedAt: new Date(), complete: d.complete })); }
    catch { toast.error("The PDF could not be created. Nothing was changed."); }
  });
  const csv = (name: string, list: Record<string, unknown>[]) => { if (!downloadCsvRows(`${name}-${isoDay(new Date())}.csv`, list)) toast.info("Nothing to export for this period."); };
  const table = (key: ReserveSection, empty: string) => <EntryTable rows={rows} cols={COLS[key] ?? COLS["overview"] ?? []} onOpen={setOpen} empty={q ? "No order or seller matches that search in this period." : empty} />;

  return (
    <div className="space-y-4">
      <header className="pb-hero p-4 sm:p-5" style={{ "--pb-hero-tint": "var(--gold)" } as CSSProperties}>
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
            <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-full bg-gold/12 text-gold ring-1 ring-gold/30"><Truck className="h-5 w-5" /></span>
            <div className="min-w-0"><h2 className="text-xl font-black tracking-tight sm:text-2xl">Shipping Reserve</h2><p className="text-xs text-muted-foreground">Marketplace and Live shipping money. Kept apart from the Company Protection Reserve, seller earnings, customer funds and sales tax. PB Bazaar supplier shipping is not included.</p></div>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-wrap gap-1">{PRESETS.map(([label, days]) => { const f = days == null ? "" : isoDay(new Date(Date.now() - days * 86400000)); const on = from === f && to === ""; return <button key={label} type="button" aria-pressed={on} onClick={() => onRange(f, "")} className={`rounded-full px-3 py-1.5 text-xs font-bold ${on ? "bg-gold text-gold-foreground" : "bg-muted text-muted-foreground hover:bg-muted/70"}`}>{label}</button>; })}</div>
            <label className="text-[11px] text-muted-foreground">From<Input type="date" value={from} max={to || undefined} onChange={(e) => onRange(e.target.value, to)} className="h-8 w-36 text-xs" /></label>
            <label className="text-[11px] text-muted-foreground">To<Input type="date" value={to} min={from || undefined} onChange={(e) => onRange(from, e.target.value)} className="h-8 w-36 text-xs" /></label>
          </div>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
          <label className="relative block"><span className="sr-only">Search by order, seller, carrier or tracking number</span><Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search order number, seller, carrier or tracking" className="h-9 pl-8 text-sm" /></label>
          <div className="flex gap-2"><Button variant="outline" size="sm" disabled={!d} onClick={() => csv("shipping-reserve-lines", reserveCsvRows(found))}><Download className="h-4 w-4" />CSV</Button><Button variant="outline" size="sm" disabled={!d || busy} onClick={exportPdf}><FileText className="h-4 w-4" />PDF</Button></div>
        </div>
      </header>

      {data === undefined && <p role="status" className="text-sm text-muted-foreground">{failed ? "The Shipping Reserve could not be loaded. Nothing was changed." : "Loading the Shipping Reserve…"}</p>}
      {data === null && <p role="alert" className="text-sm text-destructive">The Shipping Reserve is restricted to the Owner.</p>}
      {data && !data.installed && <div role="status" className="rounded-xl border border-gold/40 bg-gold/8 p-3 text-xs"><p className="font-bold text-gold">Shipping records are not switched on yet</p><p className="mt-1 text-muted-foreground">Label costs, surplus, shortfalls and withdrawals start being recorded once you approve the prepared shipping packages. Until then every figure below shows a dash: nothing is estimated and no withdrawal can be made.</p></div>}
      {d && !d.complete && <p role="status" className="text-xs text-muted-foreground">This period holds more records than one screen loads. Balances are complete; lists and period totals cover the most recent records. Narrow the dates for exact period totals.</p>}
      {proof && !proof.balanced && <p role="alert" className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 rounded-xl border border-destructive/50 bg-destructive/10 p-3 text-xs text-destructive"><TriangleAlert className="h-4 w-4" />The accounting check found a difference. Open Reconciliation and run the re-check before any withdrawal.</p>}

      <ScrollStrip label="Shipping Reserve sections"><div role="tablist" aria-label="Shipping Reserve sections" className="flex gap-1">
        {RESERVE_SECTIONS.map(([key, label]) => <button key={key} role="tab" type="button" aria-selected={section === key} onClick={() => setSection(key)} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ${section === key ? "bg-gold text-gold-foreground" : "bg-muted text-muted-foreground hover:bg-muted/70"}`}>{label}</button>)}
      </div></ScrollStrip>

      {section === "overview" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3 xl:grid-cols-4">
            <Figure n={1} label="Total shipping collected" cents={v((x) => x.collectedCents)} tone="in" hint="Shipping buyers paid, less shipping refunded" />
            <Figure n={2} label="Actual shipping expenses" cents={v((x) => x.expensesCents)} tone="out" hint="Final label costs after carrier changes and refunds" />
            <Figure n={3} label="Gross shipping surplus" cents={v((x) => x.surplusCents)} tone="in" hint="Earned once the package ships. PullBid Live revenue" />
            <Figure n={4} label="Shipping Reserve balance" cents={v((x) => x.balanceCents)} tone="gold" hint="Recorded shipping earnings less completed withdrawals, to date" />
            <Figure n={5} label="Available for Owner withdrawal" cents={v((x) => x.availableCents)} tone="in" hint="Reconciled funds only, to date" />
            <Figure n={6} label="Pending reconciliation" cents={v((x) => x.pendingCents)} tone="gold" hint={k ? `${money(k.waitingToShipCents)} waiting to ship · ${money(k.underReviewCents + k.disputedCents)} under review · ${money(k.onHoldSurplusCents)} on hold` : undefined} />
            <Figure n={7} label="Outstanding seller shortfalls" cents={v((x) => x.outstandingSellerCents)} tone="gold" hint="Owed by sellers. A receivable, not funds" />
            <Figure n={8} label="Recovered seller shortfalls" cents={v((x) => x.recoveredCents)} tone="in" hint="Repays label costs. Never counted as profit" />
            <Figure n={9} label="Disputed shortfalls" cents={v((x) => x.disputedCents)} tone="out" hint="Nothing is deducted while a dispute is reviewed" />
            <Figure n={10} label="Excessive deduction corrections" cents={v((x) => x.correctionsCents)} tone="out" hint="Returned to sellers who were charged too much" />
            <Figure n={11} label="Carrier adjustments" cents={v((x) => x.carrierAdjustmentsCents)} tone="out" hint={k ? `Later carrier charges · ${money(k.labelRefundsCents)} refunded by carriers` : undefined} />
            <Figure n={12} label="Total Owner withdrawals" cents={v((x) => x.withdrawnCents)} tone="out" hint={k ? `${money(k.withdrawalsPendingCents)} in progress` : undefined} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <ReserveChart title="Collections, label costs and surplus" entries={d?.entries ?? []} keys={["collected", "expenses", "surplus"]} lineKey="surplus" />
            <ReserveChart title="Seller shortfalls" entries={d?.entries ?? []} keys={["outstanding", "recovered", "disputed"]} />
          </div>
          <Block title="What is actual money, and what is not" right={<span className="text-[11px] text-muted-foreground">As of today</span>}>
            {d && k ? (
              <dl>
                <Line2 k="Recorded shipping earnings" note="Accounting balance: surplus less PullBid Live's own verified shipping expenses" v={money(d.position.earnedCents)} tone="in" />
                <Line2 k="On hold" note="Pending obligation: orders with an open dispute, chargeback or cancellation" v={money(-d.position.onHoldCents)} tone="out" />
                <Line2 k="Label money still out" note="Outstanding receivable: owed by sellers or under review. Not cash until recovered" v={money(-d.position.outstandingCents)} tone="out" />
                <Line2 k="Owner withdrawals" note={`${money(d.position.withdrawalsCompletedCents)} completed · ${money(d.position.withdrawalsPendingCents)} in progress`} v={money(-(d.position.withdrawalsCompletedCents + d.position.withdrawalsPendingCents))} tone="out" />
                <Line2 k="Reconciled balance" note={d.position.netCents < 0 ? "Below zero: PullBid Live has paid more for labels than it has earned and recovered" : undefined} v={money(d.position.netCents)} tone={d.position.netCents < 0 ? "out" : "gold"} bold />
                <Line2 k="Available for Owner withdrawal" note="Never above the reconciled balance or the overall platform balance" v={money(d.position.availableCents)} tone="in" bold />
                <Line2 k="Held from sellers during a dispute time" note="The sellers' money, not PullBid Live's. Settles a confirmed amount or goes back to their earnings" v={money(d.position.sellerHoldsCents)} />
                <Line2 k="Due back to sellers" note="Pending liability: added to each seller's next earnings" v={money(d.position.sellerCreditsCents)} />
              </dl>
            ) : <p className="text-xs text-muted-foreground">Balances appear here once shipping records are switched on.</p>}
          </Block>
          <Block title="Recent shipping lines">{table("overview", "No shipping records in this period.")}</Block>
        </div>
      )}

      {section === "collections" && <div className="space-y-3"><div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3"><Figure label="Total shipping collected" cents={v((x) => x.collectedCents)} tone="in" /><Figure label="Still to be earned (not shipped)" cents={v((x) => x.waitingToShipCents)} tone="gold" /><Figure label="Gross shipping surplus" cents={v((x) => x.surplusCents)} tone="in" /></div><Block title="Shipping collected, by order">{table("collections", "No shipping was collected in this period.")}</Block></div>}
      {section === "expenses" && <div className="space-y-3"><div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4"><Figure label="Actual shipping expenses" cents={v((x) => x.expensesCents)} tone="out" /><Figure label="Carrier adjustments" cents={v((x) => x.carrierAdjustmentsCents)} tone="out" /><Figure label="Refunded by carriers" cents={v((x) => x.labelRefundsCents)} tone="in" /><Figure label="PullBid Live's own shipping expense" cents={v((x) => x.platformExpenseCents)} tone="out" hint="Only verified PullBid Live errors" /></div><Block title="Label costs, by order">{table("expenses", "No labels were bought in this period.")}</Block></div>}
      {section === "surplus" && <div className="space-y-3"><div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3"><Figure label="Gross shipping surplus" cents={v((x) => x.surplusCents)} tone="in" hint="Belongs to PullBid Live. Not refunded to buyers unless a refund or the law requires it" /><Figure label="Waiting to ship" cents={v((x) => x.waitingToShipCents)} tone="gold" /><Figure label="Surplus on hold" cents={v((x) => x.onHoldSurplusCents)} tone="gold" /></div><Block title="Surplus, by order">{table("surplus", "No surplus in this period.")}</Block></div>}
      {section === "shortfalls" && <div className="space-y-3"><div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4"><Figure label="Outstanding seller shortfalls" cents={v((x) => x.outstandingSellerCents)} tone="gold" /><Figure label="Recovered seller shortfalls" cents={v((x) => x.recoveredCents)} tone="in" hint="Repays the label. Not added to surplus" /><Figure label="Disputed shortfalls" cents={v((x) => x.disputedCents)} tone="out" /><Figure label="Held during the dispute time" cents={v((x) => x.heldCents)} hint="Not a deduction until the time ends or a reviewer decides" /></div><Block title="Seller shortfalls, by order">{table("shortfalls", "No shipping shortfalls in this period.")}</Block></div>}
      {section === "corrections" && <div className="space-y-3"><div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4"><Figure label="Excessive deduction corrections" cents={v((x) => x.correctionsCents)} tone="out" hint="First reduces the same seller's other confirmed shipping amounts, then returns to their earnings" /><Figure label="Held amounts released" cents={v((x) => x.holdReleasedCents)} tone="out" /><Figure label="Carrier adjustments" cents={v((x) => x.carrierAdjustmentsCents)} tone="out" /><Figure label="PullBid Live pays (verified errors)" cents={v((x) => x.platformExpenseCents)} tone="out" /></div><Block title="Corrections and adjustments, by order">{table("corrections", "No corrections or carrier adjustments in this period.")}</Block></div>}

      {section === "reconciliation" && (
        <div className="space-y-3">
          <Block title="Accounting check" right={proof && <span className={`inline-flex items-center gap-1 text-xs font-bold ${proof.balanced ? "text-money-in" : "text-destructive"}`}>{proof.balanced ? <ShieldCheck className="h-4 w-4" /> : <TriangleAlert className="h-4 w-4" />}{proof.balanced ? "Balanced" : "Needs a re-check"}</span>}>
            {d && k && proof ? (
              <dl>
                <Line2 k="Shipping collected" v={money(k.collectedCents)} tone="in" />
                <Line2 k="Label costs" v={money(-k.expensesCents)} tone="out" />
                <Line2 k="Recovered from sellers" note="Repays label costs; counted here once and never as surplus" v={money(k.recoveredCents)} tone="in" />
                <Line2 k="Cash from shipping in this period" v={money(proof.cashCents)} bold />
                <Line2 k="Earned (surplus less PullBid Live's own expenses)" v={money(proof.earnedCents)} />
                <Line2 k="Label money still out" v={money(-proof.outstandingCents)} tone="out" />
                <Line2 k="Not yet recognised (not shipped, or closed before shipping)" v={money(proof.unrecognisedCents)} />
                <Line2 k="Lines that do not balance" v={String(proof.unbalanced.length)} tone={proof.unbalanced.length ? "out" : "in"} bold />
                <Line2 k="Earnings ledger against the rules, to date" note={`Ledger ${money(d.position.earnedCents)} · rules ${money(d.position.expectedCents)}`} v={proof.ledgerDriftCents === 0 ? "Agrees" : `Differs by ${money(proof.ledgerDriftCents)}`} tone={proof.ledgerDriftCents === 0 ? "in" : "out"} bold />
              </dl>
            ) : <p className="text-xs text-muted-foreground">The check runs once shipping records are switched on.</p>}
          </Block>
          <Block title="Lines still open">{table("reconciliation", "Every line in this period is reconciled.")}</Block>
          {tools}
        </div>
      )}

      {section === "withdrawals" && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4"><Figure label="Available for Owner withdrawal" cents={d ? d.position.availableCents : null} tone="in" /><Figure label="Withdrawals in progress" cents={d ? d.position.withdrawalsPendingCents : null} tone="gold" /><Figure label="Total Owner withdrawals" cents={d ? d.position.withdrawalsCompletedCents : null} tone="out" /><Figure label="Protected, not withdrawable" cents={d ? d.position.onHoldCents + d.position.outstandingCents + d.position.sellerHoldsCents + d.position.sellerCreditsCents : null} hint="On hold, label money still out, held from sellers and due back to sellers" /></div>
          <Block title="Withdraw reconciled shipping funds" right={<span className="text-[11px] font-bold text-gold">Owner only</span>}>
            {d ? (
              <div className="space-y-3">
                <label className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 text-sm"><input type="checkbox" checked={d.position.withdrawalsEnabled} disabled={busy || !onSwitch} onChange={(e) => { const next = e.target.checked; if (onSwitch) void run(() => onSwitch(next)); }} /><span>Allow Shipping Reserve withdrawals <span className="text-xs text-muted-foreground">({d.position.withdrawalsEnabled ? "on" : "off"}; every change is kept in the audit history)</span></span></label>
                <div className="grid gap-2 sm:grid-cols-[9rem_12rem_minmax(0,1fr)_auto] sm:items-end">
                  <label className="text-xs text-muted-foreground">Amount in dollars<Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0.00" /></label>
                  <label className="text-xs text-muted-foreground">Send to<select value={dest} onChange={(e) => setDest(e.target.value === "owner_personal" ? "owner_personal" : "platform_bank")} className="mt-0 block h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"><option value="platform_bank">Company bank account</option><option value="owner_personal">Owner account</option></select></label>
                  <label className="text-xs text-muted-foreground">Note (optional)<Input value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} /></label>
                  <Button disabled={busy || problem != null || !onWithdraw} onClick={() => { if (onWithdraw && window.confirm(`Request a withdrawal of ${money(amountCents)} from the Shipping Reserve?`)) void run(async () => { await onWithdraw({ amountCents, destination: dest, notes: notes.trim() || null }); setAmount(""); setNotes(""); }); }}>Request withdrawal</Button>
                </div>
                <p role="status" className="text-xs text-muted-foreground">{problem ?? `${money(amountCents)} of ${money(d.position.availableCents)} available.`} Disputed and held amounts, label money still out, customer funds, seller earnings and collected tax can never be withdrawn here.</p>
              </div>
            ) : <p className="text-xs text-muted-foreground">Withdrawals are not available until shipping records are switched on and you approve them.</p>}
          </Block>
          <Block title="Shipping Reserve withdrawals">
            {!d || d.withdrawals.length === 0 ? <p className="text-xs text-muted-foreground">No withdrawals yet.</p> : (
              <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-xs"><thead className="text-left text-muted-foreground"><tr><th className="py-1.5 pr-2">Requested</th><th className="pr-2">Status</th><th className="pr-2">Sent to</th><th className="pr-2">Note</th><th className="text-right">Amount</th></tr></thead>
                <tbody>{d.withdrawals.map((w) => <tr key={w.id} className="border-t border-border/40"><td className="whitespace-nowrap py-1.5 pr-2">{stamp(w.requestedAt)}</td><td className="pr-2 capitalize">{w.status}</td><td className="pr-2">{w.destination === "owner_personal" ? "Owner account" : "Company bank account"}</td><td className="max-w-[24ch] truncate pr-2">{w.notes ?? "—"}</td><td className="text-right font-bold tabular-nums text-destructive">{money(-w.amountCents)}</td></tr>)}</tbody></table></div>
            )}
          </Block>
        </div>
      )}

      {section === "reports" && (
        <div className="space-y-3">
          <Block title="Download reports" right={<span className="text-[11px] text-muted-foreground">{rangeLabel}{q ? " · filtered by search" : ""}</span>}>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" disabled={!d} onClick={() => csv("shipping-reserve-lines", reserveCsvRows(found))}><Download className="h-4 w-4" />Order lines (CSV)</Button>
              <Button variant="outline" size="sm" disabled={!d} onClick={() => csv("shipping-reserve-audit", (d?.audit ?? []).map((a) => ({ when: a.at, record: a.source, event: a.kind, order_id: a.orderId ?? "", amount_cents: a.amountCents ?? "", reference: a.reference, by: a.actorId ?? "", note: a.notes ?? "" })))}><Download className="h-4 w-4" />Audit history (CSV)</Button>
              <Button variant="outline" size="sm" disabled={!d} onClick={() => csv("shipping-reserve-withdrawals", (d?.withdrawals ?? []).map((w) => ({ requested_at: w.requestedAt, status: w.status, sent_to: w.destination, amount_cents: w.amountCents, completed_at: w.completedAt ?? "", note: w.notes ?? "", id: w.id })))}><Download className="h-4 w-4" />Withdrawals (CSV)</Button>
              <Button variant="outline" size="sm" disabled={!d || busy} onClick={exportPdf}><FileText className="h-4 w-4" />Summary report (PDF)</Button>
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">Reports contain label costs and are for the Owner only. Amounts in CSV files are whole cents.</p>
          </Block>
          <Block title="Audit history" right={<span className="text-[11px] text-muted-foreground">{d ? `${d.audit.length} records` : ""}</span>}>
            {!d || d.audit.length === 0 ? <p className="text-xs text-muted-foreground">No records in this period.</p> : (
              <div className="max-h-[28rem] overflow-auto"><table className="w-full min-w-[640px] text-xs"><thead className="sticky top-0 bg-card text-left text-muted-foreground"><tr><th className="py-1.5 pr-2">When</th><th className="pr-2">Record</th><th className="pr-2">Event</th><th className="pr-2">Order</th><th className="pr-2 text-right">Amount</th><th>Reference</th></tr></thead>
                <tbody>{d.audit.slice(0, 500).map((a) => { const e = a.orderId ? d.entries.find((x) => x.orderId === a.orderId) : undefined; return <tr key={`${a.source}-${a.reference}`} className="border-t border-border/40"><td className="whitespace-nowrap py-1.5 pr-2">{stamp(a.at)}</td><td className="pr-2">{a.source}</td><td className="pr-2">{a.kind.replace(/_/g, " ")}</td><td className="pr-2">{e ? <button type="button" className="font-bold text-gold hover:underline" onClick={() => setOpen(e)}>{e.orderNumber ?? e.orderId.slice(0, 8)}</button> : a.orderId ? a.orderId.slice(0, 8) : "—"}</td><td className="pr-2 text-right tabular-nums">{a.amountCents == null ? "—" : money(a.amountCents)}</td><td className="max-w-[26ch] truncate text-muted-foreground" title={a.reference}>{a.reference}</td></tr>; })}</tbody></table></div>
            )}
          </Block>
        </div>
      )}

      <Dialog open={open != null} onOpenChange={(o) => { if (!o) setOpen(null); }}>
        <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
          {open && d && (
            <>
              <DialogHeader><DialogTitle>Order {open.orderNumber ?? open.orderId.slice(0, 8)}</DialogTitle><DialogDescription>{entryStatus(open)} · {open.division === "live" ? "Live" : "Marketplace"}{open.environment === "test" ? " · test label, not real money" : ""}</DialogDescription></DialogHeader>
              <dl>
                <Line2 k="Order" v={open.orderId} /><Line2 k="Item" v={open.title ?? "—"} /><Line2 k="Seller" v={open.sellerName ? `@${open.sellerName}` : open.sellerId} /><Line2 k="Carrier and tracking" v={`${open.carriers ?? "—"} · ${open.tracking ?? "no tracking number"}`} />
                <Line2 k="Shipping collected from the buyer" v={money(open.collectedCents)} tone="in" /><Line2 k="Final label cost" note={`Purchase ${money(open.purchaseCents)} · carrier adjustments ${money(open.adjustmentsCents)} · carrier refunds ${money(open.labelRefundsCents)}`} v={money(-open.labelCostCents)} tone="out" />
                <Line2 k="Surplus earned" v={money(Math.max(open.earnedCents, 0))} tone="in" /><Line2 k="PullBid Live's own expense" v={money(open.platformExpenseCents)} tone="out" />
                <Line2 k="Shortfall" note={open.caseState ? `Case: ${open.caseState.replace(/_/g, " ")}${open.caseOrigin ? ` · ${open.caseOrigin.replace(/_/g, " ")}` : ""}${open.reasonCode ? ` · ${open.reasonCode.replace(/_/g, " ")}` : ""}` : undefined} v={money(open.shortfallCents)} />
                <Line2 k="Seller's confirmed share" v={money(open.sellerShortfallCents)} /><Line2 k="Under review or disputed" v={money(open.reviewCents)} /><Line2 k="Held during the dispute time" v={money(open.heldCents)} /><Line2 k="Recovered from the seller" v={money(open.recoveredCents)} tone="in" /><Line2 k="Still owed by the seller" v={money(sellerOwesCents(open))} tone="gold" /><Line2 k="Returned to the seller" v={money(open.returnedCents + open.holdReleasedCents)} tone="out" />
                <Line2 k="Accounting check" v={entryBalanced(open) ? "Balanced" : "Does not balance"} tone={entryBalanced(open) ? "in" : "out"} bold />
              </dl>
              <h4 className="mt-3 text-xs font-extrabold">Labels</h4>
              <ul className="text-xs">{d.labels.filter((l) => l.orderId === open.orderId && l.environment === open.environment).map((l) => <li key={l.transactionId} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-b border-border/40 py-1"><span className="min-w-0 truncate">{l.carrier ?? "Carrier"} {l.service ?? ""} · {l.transactionId}{l.refundStatus !== "none" ? ` · refund ${l.refundStatus}` : ""}</span><span className="tabular-nums">{money(l.costCents + l.adjustmentCents - l.refundedCents)}</span></li>)}</ul>
              <h4 className="mt-3 text-xs font-extrabold">History for this order</h4>
              <ul className="text-xs">{d.audit.filter((a) => a.orderId === open.orderId).map((a) => <li key={`${a.source}-${a.reference}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-b border-border/40 py-1"><span className="min-w-0">{stamp(a.at)} · {a.source} · {a.kind.replace(/_/g, " ")}{a.notes ? ` · ${a.notes}` : ""}</span><span className="tabular-nums">{a.amountCents == null ? "" : money(a.amountCents)}</span></li>)}</ul>
            </>
          )}
        </DialogContent>
      </Dialog>
      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Landmark className="h-3.5 w-3.5" />The $0.80 rule for one or two cards, combined shipping, signature confirmation and insurance are unchanged; this screen only reports on them.</p>
    </div>
  );
}

/** Loads the records for the chosen dates and connects the Owner's two actions. */
export function ShippingReserveDashboard({ tools }: { tools?: ReactNode }) {
  const qc = useQueryClient();
  const read = useServerFn(getShippingReserveFn), flip = useServerFn(setShippingReserveWithdrawalsFn), ask = useServerFn(requestShippingReserveWithdrawalFn);
  const [from, setFrom] = useState(() => isoDay(new Date(Date.now() - 90 * 86400000)));
  const [to, setTo] = useState("");
  const since = from ? new Date(`${from}T00:00:00Z`).toISOString() : null, until = to ? new Date(new Date(`${to}T00:00:00Z`).getTime() + 86400000).toISOString() : null;
  const query = useQuery({ queryKey: ["shipping-reserve", since, until], queryFn: () => read({ data: { since, until } }) });
  const done = (r: { ok: true } | { ok: false; error: string }, okText: string) => { if (r.ok) { toast.success(okText); void qc.invalidateQueries({ queryKey: ["shipping-reserve"] }); } else toast.error(r.error); };
  return (
    <ShippingReserveView data={query.isError ? undefined : query.data} failed={query.isError} from={from} to={to} onRange={(f, t) => { setFrom(f); setTo(t); }} tools={tools}
      onSwitch={async (enabled) => { try { done(await flip({ data: { enabled } }), enabled ? "Shipping Reserve withdrawals are on." : "Shipping Reserve withdrawals are off."); } catch { toast.error("That change was not saved. Nothing was changed."); } }}
      onWithdraw={async (input) => { try { done(await ask({ data: input }), "Withdrawal requested."); } catch { toast.error("The withdrawal was not requested. Nothing was changed."); } }} />
  );
}
