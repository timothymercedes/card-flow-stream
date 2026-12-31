// Owner Finance: Seller Payout & Connect Fee Reserve. Every figure is a sum of recorded lines or Stripe's own records;
// nothing is estimated except where it says "estimate". Nothing here moves money, charges a fee or changes a switch.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getPayoutFeeReserveFn } from "@/lib/withdrawalFee.functions";
import { KIND_LABEL, reserveCsv, type ReservePosition } from "@/lib/payoutFeeReserve";
import { saveBlob } from "@/lib/csvDownload";
import { printPlainText } from "@/lib/printText";

const usd = (cents: number | null) => cents === null ? "—" : `${cents < 0 ? "−" : ""}$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const Off = ({ on }: { on: boolean }) => <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${on ? "bg-emerald-500/15 text-emerald-600" : "bg-muted text-muted-foreground"}`}>{on ? "On" : "Off"}</span>;

function figures(p: ReservePosition): [string, string][] {
  return [
    ["Withdrawal fees collected", usd(p.feesCollectedCents)], ["Fees returned to sellers", usd(-p.feesRefundedCents)],
    ["Stripe monthly account charges", usd(-p.accountMonthCents)], ["Stripe standard payout charges", usd(-p.standardPayoutCents)], ["Stripe instant payout charges", usd(-p.instantPayoutCents)], ["Stripe charges returned", usd(p.costRefundsCents)],
    ["Corrections", usd(p.adjustmentsCents)], ["Reserve balance (a record, not a separate bank account)", usd(p.balanceCents)],
    ["Charges expected, not yet billed", usd(p.commitmentsCents)], ["Shortfall", usd(p.shortfallCents)],
    ["Owner-approved reserve target", p.targetCents === null ? "Not set" : usd(p.targetCents)], ["Surplus above commitments and target", p.surplusCents === null ? "Not available until a target is approved" : usd(p.surplusCents)],
  ];
}

export function PayoutFeeReserveCard() {
  const read = useServerFn(getPayoutFeeReserveFn);
  const [environment, setEnvironment] = useState<"live" | "sandbox">("live");
  const [from, setFrom] = useState(""), [to, setTo] = useState("");
  const since = from ? new Date(`${from}T00:00:00Z`).toISOString() : null, until = to ? new Date(new Date(`${to}T00:00:00Z`).getTime() + 86400000).toISOString() : null;
  const q = useQuery({ queryKey: ["payout-fee-reserve", environment, since, until], retry: false, queryFn: () => read({ data: { environment, since, until } }) });
  const d = q.data;

  const report = () => {
    if (!d) return "";
    const rows = (title: string, list: [string, string][]) => [title, ...list.map(([k, v]) => `  ${k}: ${v}`), ""].join("\n");
    return [
      `Environment: ${d.environment === "live" ? "Real payments" : "Test"}`, `Period shown: ${from || "beginning"} to ${to || "today"}`, `Generated: ${when(new Date().toISOString())}`, "",
      rows("Switches", [["Standard withdrawal fee", d.policy.switches.standardFeeOn ? "On" : "Off"], ["Instant withdrawals", d.policy.switches.instantAvailable ? "On" : "Off"], ["Instant withdrawal fee", d.policy.switches.instantFeeOn ? "On" : "Off"], ["Surplus transfer to company earnings", "Off"]]),
      d.installed ? rows("Reserve position (all recorded lines)", figures(d.position)) + rows("In the period shown", figures(d.period).slice(0, 7)) : "The reserve record is prepared but not installed. No line exists.\n",
      d.proposal ? rows("Proposed entries for Stripe's past charges (NOT posted)", d.proposal.proposed.map((p) => [`${when(p.at)}  ${KIND_LABEL[p.kind]}  ${p.providerRef}`, usd(p.amountCents)])) : "",
      ...d.lines.map((l) => `${l.id}  ${when(l.createdAt)}  ${KIND_LABEL[l.kind]}  ${usd(l.amountCents)}  ${l.providerRef ?? l.payoutRequestId ?? ""}`),
    ].join("\n");
  };

  return (
    <Card className="p-4 sm:p-5">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-black tracking-tight">Seller Payout &amp; Connect Fee Reserve</h2>
          <p className="mt-1 text-sm text-muted-foreground">A separate internal record of withdrawal fees collected and what Stripe actually charges for payouts and seller accounts. It is not a separate bank account, it is not part of commissions, card processing, shipping, tax, the Protection Reserve or any seller's money, and nothing can be withdrawn from it.</p>
        </div>
        <select aria-label="Environment" className="h-9 rounded-md border bg-background px-2 text-sm" value={environment} onChange={(e) => setEnvironment(e.target.value === "sandbox" ? "sandbox" : "live")}>
          <option value="live">Real payments</option><option value="sandbox">Test</option>
        </select>
      </div>

      {q.isLoading ? <p className="mt-4 text-sm text-muted-foreground">Loading…</p> : q.isError || !d ? <p className="mt-4 text-sm text-destructive">The reserve could not be read. Nothing was changed.</p> : (
        <div className="mt-4 space-y-5">
          <section>
            <h3 className="text-sm font-bold">Switches (view only)</h3>
            <ul className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
              <li className="flex items-center justify-between gap-2 rounded-md border p-2"><span>Standard withdrawal fee (proposed $1.00 under $20.00, 2% to $99.99, 1% from $100.00)</span><Off on={d.policy.switches.standardFeeOn} /></li>
              <li className="flex items-center justify-between gap-2 rounded-md border p-2"><span>Instant withdrawals</span><Off on={d.policy.switches.instantAvailable} /></li>
              <li className="flex items-center justify-between gap-2 rounded-md border p-2"><span>Instant withdrawal fee (proposed 2%)</span><Off on={d.policy.switches.instantFeeOn} /></li>
              <li className="flex items-center justify-between gap-2 rounded-md border p-2"><span>Surplus transfer to company earnings</span><Off on={false} /></li>
            </ul>
            {d.policy.offBecause.length > 0 && <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">{d.policy.offBecause.map((r) => <li key={r}>{r}</li>)}</ul>}
            <p className="mt-2 text-xs text-muted-foreground">Sellers withdraw free today, exactly as before. The fee is calculated on the amount the seller asks to withdraw; the deposit is that amount less the fee.</p>
          </section>

          <section>
            <h3 className="text-sm font-bold">Proposed fees, if switched on</h3>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[34rem] text-left text-sm">
                <thead className="text-xs text-muted-foreground"><tr><th className="py-1 pr-3">Withdrawal</th><th className="pr-3">Method</th><th className="pr-3">Seller fee</th><th className="pr-3">Seller receives</th><th className="pr-3">Stripe cost (estimate)</th><th>Reserve effect (estimate)</th></tr></thead>
                <tbody>{d.policy.samples.map((s) => <tr key={`${s.grossCents}-${s.method}`} className="border-t"><td className="py-1 pr-3 font-semibold">{usd(s.grossCents)}</td><td className="pr-3">{s.method === "standard" ? "Standard" : "Instant"}</td><td className="pr-3">{usd(s.feeCents)}</td><td className="pr-3">{usd(s.netCents)}</td><td className="pr-3">{usd(-s.providerEstimateCents)}</td><td>{usd(s.reserveEffectCents)}</td></tr>)}</tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">The Stripe cost column uses Stripe's published list prices (standard 0.25% + $0.25, instant 1% with a $0.50 minimum) on the amount sent. Stripe has not confirmed these as PullBid Live's contract rates, whether they stack, or whether they bill on the amount requested or sent. The $2.00 monthly charge per seller with a payout is not included in a row.</p>
            <p className="mt-1 text-xs text-muted-foreground">Proposed schedule: standard withdrawals under $20.00 pay a flat $1.00, $20.00 through $99.99 pay 2%, and $100.00 or more pay 1%. Thus $19.99 costs $1.00, $20.00 costs $0.40, $99.99 costs $2.00 and $100.00 costs $1.00. Instant withdrawals pay 2% at any amount. Amounts of $1.00 or less, or a net below Stripe's supported minimum, need an explicit Owner exception/minimum decision before any activation; no new minimum is set here.</p>
          </section>

          <section>
            <div className="flex flex-wrap items-end gap-2">
              <h3 className="mr-auto text-sm font-bold">Reserve record</h3>
              <div><Label htmlFor="pfr-from" className="text-xs">From</Label><Input id="pfr-from" type="date" value={from} max={to || isoDay(new Date())} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40" /></div>
              <div><Label htmlFor="pfr-to" className="text-xs">To</Label><Input id="pfr-to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="h-9 w-40" /></div>
              <Button variant="outline" size="sm" disabled={!d.installed} onClick={() => saveBlob(`payout-fee-reserve-${environment}-${isoDay(new Date())}.csv`, new Blob([reserveCsv(d.lines)], { type: "text/csv;charset=utf-8" }))}>CSV</Button>
              <Button variant="outline" size="sm" onClick={() => { if (!printPlainText("Seller Payout & Connect Fee Reserve — PullBid Live", report())) toast.error("Your browser blocked the print window."); }}>Print or save as PDF</Button>
            </div>
            {!d.installed ? (
              <p className="mt-2 rounded-md border border-dashed p-3 text-sm text-muted-foreground">The reserve record is prepared and tested but not installed, because adding it to the database needs your approval. No line exists, so every figure is empty rather than zero.</p>
            ) : (
              <>
                {!d.complete && <p className="mt-2 text-xs text-destructive">Not every line could be loaded; totals may be incomplete.</p>}
                <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">{figures(d.position).map(([k, v]) => <div key={k} className="flex justify-between gap-3 border-b py-1"><dt className="text-muted-foreground">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>)}</dl>
                <p className="mt-2 text-xs text-muted-foreground">Balances count every recorded line. The list below shows the {d.lines.length} line(s) in the dates chosen.</p>
                <ul className="mt-2 max-h-72 divide-y overflow-y-auto text-sm">
                  {d.lines.length === 0 ? <li className="py-2 text-muted-foreground">No lines in these dates.</li> : d.lines.slice().reverse().map((l) => <li key={l.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-1.5"><span className="min-w-0"><span className="font-medium">{KIND_LABEL[l.kind]}</span><span className="block truncate text-xs text-muted-foreground">{when(l.createdAt)}{l.period ? ` · ${l.period}` : ""}{l.providerRef ? ` · ${l.providerRef}` : ""}{l.note ? ` · ${l.note}` : ""}</span></span><span className="font-semibold tabular-nums">{usd(l.amountCents)}</span></li>)}
                </ul>
              </>
            )}
          </section>

          <section>
            <h3 className="text-sm font-bold">Stripe's past payout and account charges — proposed entries, not posted</h3>
            {!d.proposal ? <p className="mt-2 text-sm text-muted-foreground">{environment === "live" ? "Stripe's records can be read only on the published site. Nothing is shown here rather than a guess." : "Past charges are proposed for real payments only."}</p> : d.proposal.proposed.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Stripe shows no payout or seller-account charge that is not already recorded.</p> : (
              <>
                <ul className="mt-2 divide-y text-sm">{d.proposal.proposed.map((p) => <li key={p.providerRef} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-1.5"><span className="min-w-0"><span className="font-medium">{KIND_LABEL[p.kind]}</span><span className="block truncate text-xs text-muted-foreground">{when(p.at)} · {p.description} · {p.providerRef}</span></span><span className="font-semibold tabular-nums">{usd(p.amountCents)}</span></li>)}</ul>
                <p className="mt-2 text-sm">If posted: reserve balance {usd(d.proposal.impact.beforeBalanceCents)} → <strong>{usd(d.proposal.impact.afterBalanceCents)}</strong> (shortfall {usd(d.proposal.impact.afterShortfallCents)}). No seller balance, commission, shipping, tax or processing figure changes.</p>
              </>
            )}
            <p className="mt-2 text-xs text-muted-foreground">Recording past charges is a separate approval. Stripe charges for tax calculations and card processing are left out here; they belong to other records.</p>
          </section>
        </div>
      )}
    </Card>
  );
}
