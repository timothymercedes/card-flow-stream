import { PagedRecords } from '@/components/admin/ManagementKit';
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { recordOwnerTaxPayment } from "@/lib/taxRegister.functions";
import { taxPaymentProblem, type TaxPaymentLine } from "@/lib/tax/taxCenter";

const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export type TaxPaymentsData = {
  lines: TaxPaymentLine[]; heldCents: number; remittedCents: number; noStateCents: number; stillOwedCents: number;
  read: boolean; recordedRead: boolean; recorded: { id: number; code: string; at: string; changeCents: number }[];
};

/** Owner Tax Center: tax held for each state against the payments the Owner recorded. Recording a payment moves no money. */
export function TaxPaymentsPanel({ payments, complete }: { payments: TaxPaymentsData; complete: boolean }) {
  const [paying, setPaying] = useState<TaxPaymentLine | null>(null);
  const p = payments;
  return (
    <Card className="p-4" data-testid="tax-payments">
      <h2 className="font-semibold">Tax payments to states — all years, real payments</h2>
      <p className="mt-1 text-sm text-muted-foreground">Sales tax is kept apart from company earnings, so it is never part of the earnings withdrawal in Finance. When you pay a state, record the payment here: it lowers what is still to pay. Recording a payment does not move any money.</p>
      {!p.read ? <p role="alert" className="mt-3 text-sm text-destructive">The record of payments to states could not be read.</p> : <>
        <dl className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
          <div><dt className="text-muted-foreground">Tax held for the states</dt><dd className="text-lg font-semibold tabular-nums">{usd(p.heldCents)}</dd></div>
          <div><dt className="text-muted-foreground">Recorded as paid to states</dt><dd className="text-lg font-semibold tabular-nums">{usd(p.remittedCents)}</dd></div>
          <div><dt className="text-muted-foreground">Still to pay</dt><dd className="text-lg font-semibold tabular-nums">{usd(p.stillOwedCents)}</dd></div>
        </dl>
        {!complete && <p role="alert" className="mt-3 rounded-md bg-destructive/10 px-2 py-1.5 text-sm text-destructive">Some sales could not be read, so payments cannot be recorded right now.</p>}
        {p.lines.length === 0 ? <p className="mt-3 text-sm">No tax is held for any state.</p> :
          <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[520px] text-sm">
            <thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-3">State</th><th className="py-1 pr-3 text-right">Tax held</th><th className="py-1 pr-3 text-right">Paid to the state</th><th className="py-1 pr-3 text-right">Still to pay</th><th className="py-1" /></tr></thead>
            <tbody>{p.lines.map((l) => (
              <tr key={l.code} className="border-t border-border">
                <td className="py-1.5 pr-3 font-medium">{l.code} <span className="font-normal text-muted-foreground">{l.name}</span></td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{usd(l.heldCents)}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{usd(l.remittedCents)}</td>
                <td className="py-1.5 pr-3 text-right font-medium tabular-nums">{usd(l.stillOwedCents)}</td>
                <td className="py-1.5 text-right">{l.stillOwedCents > 0
                  ? <Button size="sm" disabled={!complete} onClick={() => setPaying(l)} aria-label={`Record a tax payment to ${l.name}`}>Record tax payment</Button>
                  : <span className="text-xs text-muted-foreground">Paid in full</span>}</td>
              </tr>))}
            </tbody>
          </table></div>}
        {p.noStateCents > 0 && <p className="mt-3 text-sm text-amber-600">{usd(p.noStateCents)} of held tax has no state on record, so it cannot be marked as paid here.</p>}
        <h3 className="mt-4 text-sm font-medium">Payments recorded</h3>
        {!p.recordedRead ? <p className="mt-1 text-sm">This record could not be read.</p> : p.recorded.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">No payment to a state has been recorded yet.</p> :
          <ul className="mt-1 divide-y divide-border text-sm"><PagedRecords rows={p.recorded} as="li" label="payments">{(page) => page.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5">
              <span>{r.code} · {r.changeCents > 0 ? `${usd(r.changeCents)} recorded as paid` : `corrected by −${usd(-r.changeCents)}`}</span>
              <span className="text-xs text-muted-foreground">{new Date(r.at).toLocaleString()}</span>
            </li>))}</PagedRecords>
          </ul>}
        <p className="mt-3 text-xs text-muted-foreground">A payment can never be more than the tax still held for that state. To correct a figure, use Edit on that state's line in the register below; every change is kept permanently.</p>
      </>}
      {paying && <PayDialog key={paying.code} line={paying} onClose={() => setPaying(null)} />}
    </Card>
  );
}

function PayDialog({ line, onClose }: { line: TaxPaymentLine; onClose: () => void }) {
  const save = useServerFn(recordOwnerTaxPayment);
  const client = useQueryClient();
  const [amount, setAmount] = useState((line.stillOwedCents / 100).toFixed(2));
  const [problem, setProblem] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: async () => {
      const n = Number(amount.trim());
      const cents = Number.isFinite(n) ? Math.round(n * 100) : 0;
      const bad = taxPaymentProblem(cents, line.stillOwedCents);
      if (bad) throw new Error(bad);
      const r = await save({ data: { code: line.code, amountCents: cents } });
      if (!r.ok) throw new Error(r.message);
      return cents;
    },
    onSuccess: async (cents) => {
      await Promise.all([client.invalidateQueries({ queryKey: ["owner-tax-center"] }), client.invalidateQueries({ queryKey: ["owner-tax-register"] })]);
      toast.success(`${usd(cents)} recorded as paid to ${line.name}`); onClose();
    },
    onError: (e) => setProblem(e instanceof Error ? e.message : "The payment could not be recorded."),
  });
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Record a tax payment to {line.name}</DialogTitle><DialogDescription>Enter what you paid to this state. {usd(line.stillOwedCents)} is still held for it. This records the payment only; no money is moved.</DialogDescription></DialogHeader>
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); setProblem(null); m.mutate(); }}>
          <div className="grid gap-1.5"><Label htmlFor="tp-amount">Amount paid ($)</Label>
            <Input id="tp-amount" inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setProblem(null); }} aria-invalid={problem ? true : undefined} aria-describedby={problem ? "tp-problem" : undefined} /></div>
          {problem && <p id="tp-problem" role="alert" className="text-sm text-destructive">{problem}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={m.isPending}>{m.isPending ? "Recording…" : "Record payment"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
