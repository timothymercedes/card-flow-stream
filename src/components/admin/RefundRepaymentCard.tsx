import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { MANUAL_REPAYMENT_METHODS, METHOD_LABELS, centsToDollars, confirmBlocker, dollarsToCents, repaymentFormProblems, repaymentStage, type RepaymentCase, type RepaymentForm } from "@/lib/refundRepaymentStaff";
import type { ManualRepaymentMethod } from "@/lib/refundManualRepayment";

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : "—");
const STAGE = { waiting: "Waiting to be repaid", needs_confirmation: "Recorded — needs a second staff member", confirmed: "Repaid and confirmed" } as const;
export type RepaymentEntry = { caseKey: string; amountCents: number; method: string; reference: string; sentOn: string; note?: string };

/** One refund case: the exact amount owed, the repayment record, and the two-person steps. */
export function RefundRepaymentCard({ c, viewerId, onRecord, onConfirm }: {
  c: RepaymentCase; viewerId: string;
  /** Both answer the problems to show, or an empty list when the step was saved. */
  onRecord: (e: RepaymentEntry) => Promise<string[]>; onConfirm: (caseKey: string) => Promise<string[]>;
}) {
  const id = `repay-${c.caseKey}`;
  const [f, setF] = useState<RepaymentForm>({ amount: "", method: "bank_transfer", reference: "", sentOn: "", note: "" });
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const stage = repaymentStage(c), r = c.repayment, blocker = confirmBlocker(c, viewerId);
  const set = (k: keyof RepaymentForm) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function record(e: React.FormEvent) {
    e.preventDefault();
    const found = repaymentFormProblems(f, c, viewerId, Date.now());
    if (found.length) { setProblems(found); return; }
    setBusy(true);
    try { setProblems(await onRecord({ caseKey: c.caseKey, amountCents: dollarsToCents(f.amount)!, method: f.method, reference: f.reference.trim(), sentOn: f.sentOn, ...(f.note.trim() ? { note: f.note.trim() } : {}) })); }
    finally { setBusy(false); }
  }
  async function confirm() {
    setBusy(true);
    try { setProblems(await onConfirm(c.caseKey)); } finally { setBusy(false); }
  }

  return (
    <Card className="p-4" data-testid={id}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <h2 className="truncate font-semibold">Order {c.orderId.slice(0, 8)}</h2>
          <p className="text-xs text-muted-foreground">{c.environment === "live" ? "Real payment" : "Test payment"} · card refund failed {when(c.failedAt)}</p>
        </div>
        <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-xs font-medium">{STAGE[stage]}</span>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
        <div><dt className="text-muted-foreground">{stage === "waiting" ? "Still owed to the buyer" : "Amount repaid"}</dt><dd className="text-xl font-bold">{centsToDollars(r ? r.amountCents : c.owedCents)}</dd></div>
        <div><dt className="text-muted-foreground">Card refund</dt><dd>Failed for good. Must be repaid another way.</dd></div>
      </dl>

      {stage === "waiting" && (
        <form onSubmit={record} className="mt-4 space-y-3 border-t border-border pt-4" noValidate>
          <p className="text-sm font-medium">Step 1 of 2 — record the repayment after the money has left</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label htmlFor={`${id}-amount`}>Amount sent (must be exactly {centsToDollars(c.owedCents)})</Label><Input id={`${id}-amount`} inputMode="decimal" placeholder="0.00" value={f.amount} onChange={set("amount")} /></div>
            <div><Label htmlFor={`${id}-method`}>Way of paying</Label>
              <select id={`${id}-method`} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={f.method} onChange={set("method")}>
                {MANUAL_REPAYMENT_METHODS.map((m) => <option key={m} value={m}>{METHOD_LABELS[m]}</option>)}</select></div>
            <div><Label htmlFor={`${id}-ref`}>Bank or app confirmation number</Label><Input id={`${id}-ref`} value={f.reference} onChange={set("reference")} maxLength={120} autoComplete="off" /></div>
            <div><Label htmlFor={`${id}-date`}>Date the money left</Label><Input id={`${id}-date`} type="date" value={f.sentOn} onChange={set("sentOn")} /></div>
          </div>
          <div><Label htmlFor={`${id}-note`}>Note (optional)</Label><Textarea id={`${id}-note`} rows={2} maxLength={500} value={f.note} onChange={set("note")} /></div>
          <p className="text-xs text-muted-foreground">Never type a card or bank account number. Once recorded, this cannot be changed or deleted, and no card refund can be sent for this case again.</p>
          <Button type="submit" disabled={busy}>{busy ? "Checking…" : "Record repayment"}</Button>
        </form>
      )}

      {r && (
        <div className="mt-4 space-y-3 border-t border-border pt-4 text-sm">
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
            <div><dt className="text-muted-foreground">Way of paying</dt><dd>{METHOD_LABELS[r.method as ManualRepaymentMethod] ?? r.method}</dd></div>
            <div className="min-w-0"><dt className="text-muted-foreground">Confirmation number</dt><dd className="break-all">{r.reference}</dd></div>
            <div><dt className="text-muted-foreground">Money left on</dt><dd>{r.sentOn}</dd></div>
            <div><dt className="text-muted-foreground">Note</dt><dd>{r.note ?? "—"}</dd></div>
          </dl>
          <ol className="space-y-1">
            <li>1. Recorded by <strong>{r.recordedByName}</strong> · {when(r.recordedAt)}</li>
            <li>2. {r.confirmedBy ? <>Confirmed by <strong>{r.confirmedByName}</strong> · {when(r.confirmedAt)}</> : <span className="text-muted-foreground">Waiting for a second staff member to confirm</span>}</li>
          </ol>
          {stage === "needs_confirmation" && (
            <div>
              <p className="mb-2 font-medium">Step 2 of 2 — check the confirmation number against the bank or app statement</p>
              <Button onClick={confirm} disabled={busy || !!blocker}>{busy ? "Confirming…" : "Confirm repayment"}</Button>
              {blocker && <p className="mt-2 text-xs text-muted-foreground">{blocker}</p>}
            </div>
          )}
        </div>
      )}

      {problems.length > 0 && <ul role="alert" className="mt-3 list-disc space-y-1 pl-5 text-sm text-destructive">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}

      {c.history.length > 0 && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-muted-foreground">Case history ({c.history.length})</summary>
          <ul className="mt-2 space-y-1">{c.history.map((h, i) => <li key={`${h.at}-${i}`}><span className="text-muted-foreground">{when(h.at)}</span> — {h.text}</li>)}</ul>
        </details>
      )}
    </Card>
  );
}
