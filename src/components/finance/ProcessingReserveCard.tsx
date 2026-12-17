import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addOwnerProcessingReserveEntry, getOwnerProcessingReserve, syncOwnerProcessingReserve } from "@/lib/processingReserve.functions";

const usd = (cents: number) => `${cents < 0 ? "−" : ""}$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const KIND: Record<string, string> = { collected: "Collected from buyer", expense: "Stripe processing expense", refund: "Refund", funding: "Owner funding", adjustment: "Adjustment" };

/** Owner Finance: the Processing Reserve. Every figure is a sum of recorded lines; nothing is estimated and no money moves here. */
export function ProcessingReserveCard() {
  const qc = useQueryClient();
  const load = useServerFn(getOwnerProcessingReserve), add = useServerFn(addOwnerProcessingReserveEntry), sync = useServerFn(syncOwnerProcessingReserve);
  const [environment, setEnvironment] = useState<"live" | "sandbox">("live");
  const q = useQuery({ queryKey: ["owner-processing-reserve", environment], retry: false, queryFn: () => load({ data: { environment } }) });
  const [kind, setKind] = useState<"funding" | "adjustment">("funding");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  // One reference per form fill, so pressing the button twice records once.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const cents = Math.round(Number(amount) * 100);
  const valid = Number.isFinite(cents) && cents !== 0 && (kind === "adjustment" || cents > 0) && note.trim().length >= 10;
  const save = useMutation({
    mutationFn: () => add({ data: { environment, kind, amountCents: cents, note: note.trim(), requestId } }),
    onSuccess: (r) => {
      if (!r.ok) { toast.error(r.error); return; }
      toast.success(r.added ? "Recorded in the Processing Reserve" : "This entry was already recorded");
      setAmount(""); setNote(""); setRequestId(crypto.randomUUID());
      void qc.invalidateQueries({ queryKey: ["owner-processing-reserve"] });
    },
    onError: () => toast.error("The entry could not be recorded. Nothing was saved."),
  });
  const update = useMutation({
    mutationFn: () => sync(),
    onSuccess: (r) => {
      if (!r.ok) { toast.error(r.error); return; }
      toast.success(r.added > 0 ? `${r.added} new ${r.added === 1 ? "line" : "lines"} recorded` : "Nothing new to record");
      if (r.waiting + r.unreadable > 0) toast.message(`${r.waiting + r.unreadable} ${r.waiting + r.unreadable === 1 ? "payment is" : "payments are"} not recorded yet: Stripe has not reported the fee, or the payment belongs to the other payment account.`);
      void qc.invalidateQueries({ queryKey: ["owner-processing-reserve"] });
    },
    onError: () => toast.error("Payments could not be read. Nothing was recorded."),
  });
  if (q.isPending) return <Card className="p-4"><p className="text-sm text-muted-foreground">Loading the Processing Reserve…</p></Card>;
  if (q.isError || !q.data?.ok) return <Card className="p-4" data-testid="processing-reserve-refused"><h2 className="font-semibold">Processing Reserve</h2><p className="mt-2 text-sm">The Processing Reserve could not be read. It is available to the Owner only.</p></Card>;
  const p = q.data.position;
  const figures: [string, number][] = [
    ["Total collected", p.collectedCents], ["Pending", p.pendingCents], ["Available", p.availableCents], ["Processing expenses", p.expensesCents],
    ["Refunds", p.refundsCents], ["Adjustments", p.adjustmentsCents], ["Owner funding", p.fundingCents], ["Surplus", p.surplusCents], ["Shortfall", p.shortfallCents],
  ];
  return (
    <Card className="p-4" data-testid="processing-reserve">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <h2 className="min-w-0 font-semibold">Processing Reserve</h2>
        <div className="flex shrink-0 gap-1" role="group" aria-label="Payments shown">
          {(["live", "sandbox"] as const).map((e) => <Button key={e} size="sm" variant={environment === e ? "default" : "outline"} onClick={() => setEnvironment(e)}>{e === "live" ? "Real" : "Test"}</Button>)}
        </div>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">Buyer-paid card processing set against Stripe's real processing deductions. Kept apart from company revenue, seller funds, sales tax and Founder commissions. Stripe cannot hold a separate fee balance, so this is a record checked against Stripe's deductions.</p>
      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg border border-border bg-muted/40 p-2">
        <p role="status" className="min-w-0 text-sm">{p.lines === 0 ? "No lines yet. " : ""}Each settled payment where the buyer paid card processing is recorded here once a day, with the fee Stripe really deducted. Recording moves no money and changes no order, fee or payout.</p>
        <Button size="sm" variant="outline" className="shrink-0" disabled={update.isPending} onClick={() => update.mutate()}>{update.isPending ? "Updating…" : "Update now"}</Button>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {figures.map(([label, value]) => <div key={label} className="rounded-lg border border-border/70 p-2"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="text-sm font-bold tabular-nums">{usd(value)}</dd></div>)}
      </dl>
      <form className="mt-4 grid gap-2 sm:grid-cols-[auto_8rem_minmax(0,1fr)_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); if (valid && !save.isPending) save.mutate(); }}>
        <div><Label htmlFor="reserve-kind">Entry</Label>
          <select id="reserve-kind" value={kind} onChange={(e) => setKind(e.target.value as "funding" | "adjustment")} className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
            <option value="funding">Fund from company revenue</option><option value="adjustment">Adjustment (+ or −)</option>
          </select></div>
        <div><Label htmlFor="reserve-amount">Amount ($)</Label><Input id="reserve-amount" className="mt-1" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" /></div>
        <div className="min-w-0"><Label htmlFor="reserve-note">Reason (required, kept permanently)</Label><Input id="reserve-note" className="mt-1" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></div>
        <Button type="submit" disabled={!valid || save.isPending}>Record</Button>
      </form>
      <p className="mt-1 text-xs text-muted-foreground">Recording an entry moves no money. Lines can never be edited or deleted; correct a mistake with an adjustment.</p>
      <h3 className="mt-4 text-sm font-semibold">History</h3>
      {!q.data.linesRead ? <p className="mt-1 text-sm text-muted-foreground">The history could not be read.</p>
        : q.data.lines.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">No entries.</p>
        : <ul className="mt-1 divide-y divide-border/60 text-xs">{q.data.lines.map((l) => (
          <li key={l.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-1.5"><span className="min-w-0 truncate">{new Date(l.at).toLocaleString()} · {KIND[l.kind] ?? l.kind}{l.pending ? " · pending" : ""}{l.note ? ` · ${l.note}` : l.payment ? ` · ${l.payment}` : ""}</span><span className="shrink-0 font-semibold tabular-nums">{usd(l.amountCents)}</span></li>
        ))}</ul>}
    </Card>
  );
}
