import { PagedRecords } from '@/components/admin/ManagementKit';
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { bulkSetOwnerTaxRegister, getOwnerTaxRegister, recordStripeTaxRegistrations, setOwnerTaxRegister } from "@/lib/taxRegister.functions";
import { bulkChangeProblem, type BulkRegisterChange } from "@/lib/tax/taxRegisterReview";
import { TAX_NEXUS_ALERT_LABEL, TAX_REGISTER_STATUSES, TAX_REGISTER_STATUS_LABEL, type TaxRegisterStatus } from "@/lib/tax/taxRegister";

type Loaded = Extract<Awaited<ReturnType<typeof getOwnerTaxRegister>>, { ok: true }>;
type Row = Loaded["rows"][number];
const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const DECISION_REASON: Record<string, string> = {
  unknown_obligation: "State not reviewed yet", registration_required: "Registration required but not complete", calculation_failed: "Tax could not be calculated",
  registered_but_provider_not_collecting: "Register says registered, Stripe is not collecting there", register_and_provider_disagree: "Register says no tax, Stripe returned tax",
};
const tone = (s: string) => s === "registered" ? "text-emerald-400" : s === "no_sales_tax" || s === "no_obligation" ? "text-foreground" : "text-amber-400";

/** Owner Tax Center: the state-by-state register. Every figure is read from the database; an unknown figure shows a dash. */
export function TaxRegisterPanel() {
  const load = useServerFn(getOwnerTaxRegister);
  const q = useQuery({ queryKey: ["owner-tax-register"], retry: false, queryFn: () => load() });
  const [editing, setEditing] = useState<Row | null>(null);
  const [filter, setFilter] = useState<"all" | "attention" | "unknown">("all");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [bulk, setBulk] = useState(false);
  const client = useQueryClient();
  const record = useServerFn(recordStripeTaxRegistrations);
  const sync = useMutation({
    mutationFn: async () => { const r = await record(); if (!r.ok) throw new Error(r.message); return r.saved; },
    onSuccess: async (saved) => { await client.invalidateQueries({ queryKey: ["owner-tax-register"] }); toast.success(`Recorded as registered: ${saved.join(", ")}`); },
    onError: async (e) => { await client.invalidateQueries({ queryKey: ["owner-tax-register"] }); toast.error(e instanceof Error ? e.message : "Nothing was changed."); },
  });
  if (q.isPending) return <Card className="p-4"><p className="text-sm text-muted-foreground">Loading the state register…</p></Card>;
  if (q.isError || !q.data?.ok) return <Card className="p-4" data-testid="tax-register-refused"><h2 className="font-semibold">State tax register</h2><p className="mt-2 text-sm">The state register could not be read. It is available to the Owner only.</p></Card>;
  const d = q.data;
  const attention = d.rows.filter((r) => r.status === "registration_required" || r.alert === "reached" || r.alert === "approaching");
  const unknown = d.rows.filter((r) => r.status === "unknown");
  const rows = filter === "attention" ? attention : filter === "unknown" ? unknown : d.rows;
  const toggle = (code: string) => setPicked((p) => { const n = new Set(p); if (n.has(code)) n.delete(code); else n.add(code); return n; });
  const allShown = rows.length > 0 && rows.every((r) => picked.has(r.code));
  const count = (s: TaxRegisterStatus) => d.rows.filter((r) => r.status === s).length;
  const blocked = d.decisions.filter((x) => x.action === "block");
  return (
    <>
      <Card className="p-4" data-testid="tax-register">
        <h2 className="font-semibold">State tax register</h2>
        <p className="mt-1 text-sm text-muted-foreground">One line for each state, Washington D.C. and U.S. territory. Checkout follows the status you record here: registered collects Stripe's calculated tax, "registration required" and "not reviewed" stop the payment, and "no obligation" or "no sales tax" sell without tax with your reason on record. Sales figures cover paid orders in the last 12 months.</p>
        <ul className="mt-3 flex flex-wrap gap-2 text-sm">
          {TAX_REGISTER_STATUSES.map((s) => <li key={s} className="rounded-md border border-border px-2 py-1"><span className={tone(s)}>{count(s)}</span> {TAX_REGISTER_STATUS_LABEL[s].split(" — ")[0]}</li>)}
        </ul>
        <div className="mt-3 rounded-md border border-border p-3 text-sm" data-testid="tax-register-stripe">
          <h3 className="font-medium">Stripe registrations (real account)</h3>
          {!d.stripe.ok ? <p className="mt-1">Stripe's registrations could not be read from here. The real account is read on the published site only; open this page on pullbidlive.com.</p> : <>
            <p className="mt-1 text-muted-foreground">{d.stripe.registrations.length === 0 ? "Stripe lists no state registration." : `Stripe lists: ${d.stripe.registrations.map((x) => `${x.state} (${x.type === "state_sales_tax" ? "" : `${x.type.replace(/_/g, " ") || "other"}, not sales tax, `}${x.status}${x.activeFrom ? `, from ${x.activeFrom}` : ""})`).join(", ")}.`}{d.stripe.matched.length > 0 ? ` Already matching here: ${d.stripe.matched.join(", ")}.` : ""}</p>
            {d.stripe.toRecord.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-2"><span>Collecting in Stripe but not recorded as registered here: <strong>{d.stripe.toRecord.map((x) => x.code).join(", ")}</strong>.</span>
              <Button size="sm" disabled={sync.isPending} onClick={() => sync.mutate()}>{sync.isPending ? "Recording…" : `Record ${d.stripe.toRecord.length === 1 ? "it" : "them"} as registered`}</Button></div>}
            {d.stripe.missingInStripe.length > 0 && <p role="alert" className="mt-2 text-amber-400">Recorded as registered here, but Stripe is not collecting there, so checkout to these states stops: {d.stripe.missingInStripe.join(", ")}.</p>}
            <p className="mt-2 text-xs text-muted-foreground">The date recorded is the day Stripe began collecting; change it in Edit if the state's permit date differs. A state Stripe does not list is never treated as having no tax obligation.</p>
          </>}
        </div>
        {unknown.length > 0 && <p className="mt-3 rounded-md border border-border px-3 py-2 text-sm">{unknown.length} of {d.rows.length} not reviewed yet: payments shipped there are stopped. Open "Not reviewed", select the states your tax adviser has confirmed, and record them in one step.</p>}
        {attention.length > 0 && <p role="alert" className="mt-3 rounded-md border border-amber-400/50 bg-amber-400/10 px-3 py-2 text-sm">{attention.length} {attention.length === 1 ? "state needs" : "states need"} your attention: {attention.map((r) => r.code).join(", ")}.</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant={filter === "all" ? "default" : "outline"} onClick={() => setFilter("all")}>All {d.rows.length}</Button>
          <Button size="sm" variant={filter === "attention" ? "default" : "outline"} onClick={() => setFilter("attention")}>Needs attention ({attention.length})</Button>
          <Button size="sm" variant={filter === "unknown" ? "default" : "outline"} onClick={() => setFilter("unknown")}>Not reviewed ({unknown.length})</Button>
          <Button size="sm" variant="secondary" className="ml-auto" disabled={picked.size === 0} onClick={() => setBulk(true)}>Change selected ({picked.size})</Button>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-2"><input type="checkbox" className="size-4" aria-label="Select all shown" checked={allShown} onChange={() => setPicked(allShown ? new Set() : new Set(rows.map((r) => r.code)))} /></th><th className="py-1 pr-3">State</th><th className="py-1 pr-3">Status</th><th className="py-1 pr-3 text-right">Sales (12 mo)</th><th className="py-1 pr-3 text-right">Payments</th><th className="py-1 pr-3 text-right">Tax collected</th><th className="py-1 pr-3 text-right">Remitted</th><th className="py-1 pr-3">Threshold</th><th className="py-1 pr-3">Next filing</th><th className="py-1" /></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.code} className="border-t border-border align-top">
                <td className="py-1.5 pr-2"><input type="checkbox" className="size-4" aria-label={`Select ${r.name}`} checked={picked.has(r.code)} onChange={() => toggle(r.code)} /></td>
                <td className="py-1.5 pr-3 font-medium">{r.code} <span className="font-normal text-muted-foreground">{r.name}</span></td>
                <td className={`py-1.5 pr-3 ${tone(r.status)}`}>{TAX_REGISTER_STATUS_LABEL[r.status as TaxRegisterStatus] ?? r.status}{r.reason ? <span className="block text-xs text-muted-foreground">{r.reason}</span> : null}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{usd(r.salesCents)}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{r.transactions}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{usd(r.taxCollectedCents)}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{usd(r.remittedCents)}</td>
                <td className="py-1.5 pr-3">{r.pctOfThreshold == null ? "—" : `${r.pctOfThreshold}%`}{TAX_NEXUS_ALERT_LABEL[r.alert] ? <span className={`block text-xs ${r.alert === "threshold_not_set" ? "text-muted-foreground" : "text-amber-400"}`}>{TAX_NEXUS_ALERT_LABEL[r.alert]}</span> : null}</td>
                <td className="py-1.5 pr-3">{r.nextFilingDue ?? "—"}{r.filingFrequency ? <span className="block text-xs text-muted-foreground">{r.filingFrequency}</span> : null}</td>
                <td className="py-1.5 text-right"><Button size="sm" variant="outline" onClick={() => setEditing(r)} aria-label={`Edit ${r.name}`}>Edit</Button></td>
              </tr>))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Thresholds, statuses and filing dates are the ones you enter with your accountant; none are filled in for you. Once a threshold is recorded you are notified when a state reaches your warning level and again when it reaches the threshold. "Remitted" is the amount you record as paid to the state. Nothing on this page files a return or pays a state.</p>
      </Card>
      <Card className="p-4" data-testid="tax-register-decisions">
        <h2 className="font-semibold">Blocked payments and sales without tax</h2>
        {!d.decisionsRead ? <p className="mt-2 text-sm">This record could not be read.</p> : d.decisions.length === 0 ? <p className="mt-2 text-sm">Nothing recorded yet.</p> : (
          <>
            <p className="mt-1 text-sm text-muted-foreground">The latest {d.decisions.length}: {blocked.length} blocked, {d.decisions.length - blocked.length} sold without tax.</p>
            <ul className="mt-2 divide-y divide-border text-sm"><PagedRecords rows={d.decisions} as="li" label="decisions">{(page) => page.map((x) => (
              <li key={x.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5">
                <span><span className={x.action === "block" ? "text-amber-400" : ""}>{x.action === "block" ? "Blocked" : "Sold without tax"}</span> · {x.code ?? "no state"} · {DECISION_REASON[x.reason] ?? x.reason}{x.test ? " · test payment" : ""}{x.attempts > 1 ? ` · tried ${x.attempts} times` : ""}</span>
                <span className="text-xs text-muted-foreground">{new Date(x.at).toLocaleString()}</span>
              </li>))}</PagedRecords>
            </ul>
          </>)}
      </Card>
      {editing && <EditDialog key={editing.code} row={editing} onClose={() => setEditing(null)} />}
      {bulk && <BulkDialog codes={d.rows.filter((r) => picked.has(r.code)).map((r) => r.code)} onClose={(done) => { setBulk(false); if (done) setPicked(new Set()); }} />}
    </>
  );
}

/** One change for every selected state. Each state is saved through the same Owner-only rule and gets its own history line. */
function BulkDialog({ codes, onClose }: { codes: string[]; onClose: (done: boolean) => void }) {
  const save = useServerFn(bulkSetOwnerTaxRegister);
  const client = useQueryClient();
  const [status, setStatus] = useState<"" | TaxRegisterStatus>("");
  const [reason, setReason] = useState("");
  const [sales, setSales] = useState("");
  const [payments, setPayments] = useState("");
  const [warn, setWarn] = useState("");
  const m = useMutation({
    mutationFn: async () => {
      const change: BulkRegisterChange = {};
      if (status) { change.status = status; change.reason = reason.trim() || null; }
      const salesN = sales.trim() ? Number(sales) : null, payN = payments.trim() ? Number(payments) : null, warnN = warn.trim() ? Number(warn) : null;
      if ((salesN != null && !(salesN > 0)) || (payN != null && !(Number.isInteger(payN) && payN > 0)) || (warnN != null && !(Number.isInteger(warnN) && warnN >= 1 && warnN <= 100))) throw new Error("Check the numbers: thresholds must be above zero and the warning between 1 and 100.");
      if (salesN != null) change.nexusSalesCents = Math.round(salesN * 100);
      if (payN != null) change.nexusTransactions = payN;
      if (warnN != null) change.warnAtPct = warnN;
      const problem = bulkChangeProblem(change, codes.length);
      if (problem) throw new Error(problem);
      const r = await save({ data: { codes, change } });
      await client.invalidateQueries({ queryKey: ["owner-tax-register"] });
      if (!r.ok) throw new Error(`${r.message} Saved: ${r.saved.length}. Not saved: ${r.failed.join(", ") || "none"}.`);
      return r.saved.length;
    },
    onSuccess: (n) => { toast.success(`${n} ${n === 1 ? "state" : "states"} saved`); onClose(true); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "The change could not be saved."),
  });
  const field = "grid gap-1.5";
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(false); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>Change {codes.length} {codes.length === 1 ? "state" : "states"}</DialogTitle><DialogDescription>{codes.join(", ")}. Checkout follows the status as soon as you save. Anything you leave empty stays as it is for each state.</DialogDescription></DialogHeader>
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <div className={field}><Label htmlFor="tb-status">Status</Label>
            <select id="tb-status" value={status} onChange={(e) => setStatus(e.target.value as "" | TaxRegisterStatus)} className="h-11 rounded-md border border-input bg-background px-3 text-sm">
              <option value="">Leave as it is</option>
              {TAX_REGISTER_STATUSES.filter((s) => s !== "registered").map((s) => <option key={s} value={s}>{TAX_REGISTER_STATUS_LABEL[s]}</option>)}
            </select>
            <p className="text-xs text-muted-foreground">Registrations are recorded from Stripe's list or one state at a time, because each has its own date.</p></div>
          {status && status !== "unknown" && <div className={field}><Label htmlFor="tb-reason">Reason (required, at least 10 characters)</Label><Textarea id="tb-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} placeholder="Who confirmed it and when" /></div>}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className={field}><Label htmlFor="tb-sales">Sales threshold ($, 12 months)</Label><Input id="tb-sales" inputMode="decimal" value={sales} onChange={(e) => setSales(e.target.value)} placeholder="Leave as it is" /></div>
            <div className={field}><Label htmlFor="tb-pay">Payments threshold (12 months)</Label><Input id="tb-pay" inputMode="numeric" value={payments} onChange={(e) => setPayments(e.target.value)} placeholder="Leave as it is" /></div>
            <div className={field}><Label htmlFor="tb-warn">Warn me at (% of threshold)</Label><Input id="tb-warn" inputMode="numeric" value={warn} onChange={(e) => setWarn(e.target.value)} placeholder="Leave as it is" /></div>
          </div>
          <DialogFooter><Button type="button" variant="outline" onClick={() => onClose(false)}>Cancel</Button><Button type="submit" disabled={m.isPending}>{m.isPending ? "Saving…" : `Save ${codes.length}`}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const save = useServerFn(setOwnerTaxRegister);
  const client = useQueryClient();
  const [status, setStatus] = useState<TaxRegisterStatus>(row.status as TaxRegisterStatus);
  const [reason, setReason] = useState(row.reason ?? "");
  const [registeredOn, setRegisteredOn] = useState(row.registeredOn ?? "");
  const [stripeId, setStripeId] = useState(row.stripeRegistrationId ?? "");
  const [sales, setSales] = useState(row.nexusSalesCents == null ? "" : String(row.nexusSalesCents / 100));
  const [payments, setPayments] = useState(row.nexusTransactions == null ? "" : String(row.nexusTransactions));
  const [warn, setWarn] = useState(String(row.warnAtPct));
  const [frequency, setFrequency] = useState(row.filingFrequency ?? "");
  const [due, setDue] = useState(row.nextFilingDue ?? "");
  const [remitted, setRemitted] = useState(String(row.remittedCents / 100));
  const num = (v: string) => (v.trim() === "" ? null : Number(v));
  const m = useMutation({
    mutationFn: async () => {
      const salesN = num(sales), payN = num(payments), warnN = num(warn), remN = num(remitted) ?? 0;
      if ([salesN, payN, warnN, remN].some((n) => n != null && (!Number.isFinite(n) || n < 0)) || (salesN != null && salesN <= 0) || (payN != null && (payN <= 0 || !Number.isInteger(payN))) || warnN == null || warnN < 1 || warnN > 100) throw new Error("Check the numbers: thresholds must be above zero and the warning between 1 and 100.");
      const r = await save({ data: {
        code: row.code, status, reason: reason.trim() || null, registeredOn: registeredOn || null, stripeRegistrationId: stripeId.trim() || null,
        nexusSalesCents: salesN == null ? null : Math.round(salesN * 100), nexusTransactions: payN, warnAtPct: Math.round(warnN),
        filingFrequency: (frequency || null) as "monthly" | "quarterly" | "annual" | null, nextFilingDue: due || null, remittedCents: Math.round(remN * 100),
      } });
      if (!r.ok) throw new Error(r.message);
    },
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ["owner-tax-register"] }); toast.success(`${row.name} saved`); onClose(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "The change could not be saved."),
  });
  const field = "grid gap-1.5";
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{row.name} ({row.code})</DialogTitle><DialogDescription>Checkout follows this status as soon as you save. Every change is kept in a permanent history.</DialogDescription></DialogHeader>
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <div className={field}><Label htmlFor="tr-status">Status</Label>
            <select id="tr-status" value={status} onChange={(e) => setStatus(e.target.value as TaxRegisterStatus)} className="h-11 rounded-md border border-input bg-background px-3 text-sm">
              {TAX_REGISTER_STATUSES.map((s) => <option key={s} value={s}>{TAX_REGISTER_STATUS_LABEL[s]}</option>)}
            </select></div>
          <div className={field}><Label htmlFor="tr-reason">Reason {status === "registered" || status === "unknown" ? "(optional)" : "(required, at least 10 characters)"}</Label><Textarea id="tr-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className={field}><Label htmlFor="tr-reg">Registration date{status === "registered" ? " (required)" : ""}</Label><Input id="tr-reg" type="date" value={registeredOn} onChange={(e) => setRegisteredOn(e.target.value)} /></div>
            <div className={field}><Label htmlFor="tr-stripe">Stripe registration reference</Label><Input id="tr-stripe" value={stripeId} onChange={(e) => setStripeId(e.target.value)} maxLength={120} /></div>
            <div className={field}><Label htmlFor="tr-sales">Sales threshold ($, 12 months)</Label><Input id="tr-sales" inputMode="decimal" value={sales} onChange={(e) => setSales(e.target.value)} placeholder="Not set" /></div>
            <div className={field}><Label htmlFor="tr-pay">Payments threshold (12 months)</Label><Input id="tr-pay" inputMode="numeric" value={payments} onChange={(e) => setPayments(e.target.value)} placeholder="Not set" /></div>
            <div className={field}><Label htmlFor="tr-warn">Warn me at (% of threshold)</Label><Input id="tr-warn" inputMode="numeric" value={warn} onChange={(e) => setWarn(e.target.value)} /></div>
            <div className={field}><Label htmlFor="tr-freq">Filing frequency</Label>
              <select id="tr-freq" value={frequency} onChange={(e) => setFrequency(e.target.value)} className="h-11 rounded-md border border-input bg-background px-3 text-sm"><option value="">Not set</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="annual">Annual</option></select></div>
            <div className={field}><Label htmlFor="tr-due">Next filing due</Label><Input id="tr-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></div>
            <div className={field}><Label htmlFor="tr-rem">Remitted to the state ($)</Label><Input id="tr-rem" inputMode="decimal" value={remitted} onChange={(e) => setRemitted(e.target.value)} /></div>
          </div>
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={m.isPending}>{m.isPending ? "Saving…" : "Save"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
