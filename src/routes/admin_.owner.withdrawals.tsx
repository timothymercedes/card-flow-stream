import { PagedRecords } from '@/components/admin/ManagementKit';
import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Landmark } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { EmptyPanel, MetricCard, PageTitle, Panel } from "@/components/PageKit";
import { useServerLoad } from "@/components/pickup/PickupKit";
import { useAuth } from "@/hooks/useAuth";
import { checkWithdrawalWithProviderFn, getWithdrawalMonitorFn, recordWithdrawalNotSentFn, reviewWithdrawalAlertFn } from "@/lib/withdrawalMonitor.functions";
import { AGING_LABEL, MONITOR_FLAG_LABEL, MONITOR_STATE_LABEL, MONITOR_STATES, type MonitorState, type MonitorWithdrawal } from "@/lib/withdrawalMonitor";
import { CONTROL_REASON_LABEL } from "@/lib/payoutControl";

export const Route = createFileRoute("/admin_/owner/withdrawals")({
  validateSearch: z.object({ withdrawal: z.string().optional() }),
  component: WithdrawalMonitoring,
  head: () => ({ meta: [
    { title: "Withdrawal Monitoring — PullBid Live" }, { name: "description", content: "Owner-only monitoring of seller withdrawals, bank confirmations and payout control." },
    { property: "og:title", content: "Withdrawal Monitoring — PullBid Live" }, { property: "og:description", content: "Owner-only withdrawal monitoring." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
});

const money = (c: number | null | undefined) => (c == null ? "—" : `$${(c / 100).toFixed(2)}`);
const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString() : "—");
const TONE: Record<MonitorState, string> = {
  requested: "border-border text-muted-foreground", being_sent: "border-primary/50 text-primary", on_its_way: "border-primary/50 text-primary", paid: "border-gold/60 text-gold",
  not_sent: "border-border text-muted-foreground", returned: "border-destructive/60 text-destructive", needs_review: "border-destructive/60 text-destructive",
  no_sending_record: "border-highlight/60 text-highlight", cancelled: "border-border text-muted-foreground",
};
const RECON_LABEL: Record<string, string> = {
  processing_without_sending_record: "In progress with no sending record", completed_without_confirmed_payout: "Completed without a bank confirmation", paid_but_not_completed: "Bank confirmed but not completed",
  open_but_request_closed: "Still sending although the withdrawal is closed", completed_amount_not_matching_orders: "Completed amount differs from the orders it was taken from",
  sending_longer_than_one_hour: "Being sent for more than an hour", awaiting_bank_longer_than_seven_days: "Waiting on the bank for more than seven days", needs_review: "Needs review",
};

function WithdrawalMonitoring() {
  const { user, loading } = useAuth();
  const load = useServerFn(getWithdrawalMonitorFn);
  const check = useServerFn(checkWithdrawalWithProviderFn);
  const notSent = useServerFn(recordWithdrawalNotSentFn);
  const review = useServerFn(reviewWithdrawalAlertFn);
  const { data, failed, reload } = useServerLoad(() => load(), !!user);
  const [state, setState] = useState<MonitorState | "all" | "attention">("all");
  const wanted = Route.useSearch().withdrawal;
  const [open, setOpen] = useState<string | null>(wanted ?? null);
  const [busy, setBusy] = useState(false);
  const rows = data?.withdrawals ?? [];
  const shown = useMemo(() => rows.filter((w) => state === "all" || (state === "attention" ? w.flags.length > 0 : w.state === state)), [rows, state]);
  const attention = rows.filter((w) => w.flags.length > 0).length;
  // Opened from the Management search: show that exact withdrawal, expanded and in view.
  const wantedFound = !!wanted && rows.some((w) => w.id === wanted);
  useEffect(() => {
    if (!wanted || !wantedFound) return;
    setState("all"); setOpen(wanted);
    document.getElementById(`withdrawal-${wanted}`)?.scrollIntoView({ block: "center" });
  }, [wanted, wantedFound]);
  const openAlerts = (data?.alerts ?? []).filter((a) => !a.reviewed && !a.resolvedAt).length + (data?.controlEvents ?? []).filter((e) => e.alert && !e.reviewed).length
    + rows.reduce((n, w) => n + w.history.filter((h) => h.alert && !h.reviewed).length, 0);

  async function act(work: () => Promise<{ ok: boolean; message: string }>) {
    setBusy(true);
    try { const r = await work(); if (r.ok) toast.success(r.message); else toast.error(r.message); reload(); }
    catch { toast.error("That didn't go through. Nothing was changed."); }
    finally { setBusy(false); }
  }
  function askNote(question: string, min: number): string | null {
    const v = window.prompt(question)?.trim();
    if (!v) return null;
    if (v.length < min) { toast.error(`Please write at least ${min} characters.`); return null; }
    return v;
  }
  const markReviewed = (source: "sending" | "control" | "integrity", ref: string) => {
    const note = askNote("Review note (kept permanently):", 3);
    if (note) void act(() => review({ data: { source, ref, note } }));
  };

  return <AppShell><section className="mx-auto max-w-7xl space-y-5 px-4 py-6">
    <div className="flex flex-wrap gap-4 text-sm"><Link to="/admin" className="text-primary">Owner Portal</Link><Link to="/admin/finance" className="text-primary">Finance</Link></div>
    <PageTitle icon={Landmark} tone="gold" title="Withdrawal Monitoring" subtitle="Owner only. A withdrawal shows as paid only after the bank payout is confirmed by the payment provider; nothing here can mark one paid by hand." />
    {loading || (user && data === undefined && !failed) ? <p role="status" className="text-sm text-muted-foreground">Loading…</p>
      : !user || failed || !data ? <EmptyPanel role="alert" tone="error" title="Owner only">This page is available to the Owner.</EmptyPanel>
      : <>
        <Panel>
          <p className="text-sm font-semibold" data-testid="monitor-status">
            Sending withdrawals: {data.senderOpen ? "ON" : "OFF"} · Payout control on seller accounts: {data.payoutControlEnforced ? "ENFORCED" : "NOT ENFORCED"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{data.environment} · payment mode {data.paymentMode} · read {when(data.generatedAt)}</p>
        </Panel>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
          {MONITOR_STATES.map((s) => <MetricCard key={s} label={MONITOR_STATE_LABEL[s]} value={data.totals[s].count} hint={money(data.totals[s].cents)} />)}
          <MetricCard label="Needs attention" value={attention} tone="gold" />
          <MetricCard label="Open alerts" value={openAlerts} tone="gold" />
        </div>

        <Panel title="Withdrawals">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <select aria-label="Show" value={state} onChange={(e) => setState(e.target.value as MonitorState | "all" | "attention")} className="h-9 min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-sm">
              <option value="all">All withdrawals</option><option value="attention">Needs attention</option>
              {MONITOR_STATES.map((s) => <option key={s} value={s}>{MONITOR_STATE_LABEL[s]}</option>)}
            </select>
            <p className="text-xs text-muted-foreground">{shown.length} of {rows.length}</p>
          </div>
          {wanted && data && !wantedFound && <p role="alert" className="mb-3 rounded-lg border border-destructive/40 p-3 text-sm">That withdrawal is not in this list.</p>}
          <ul className="space-y-2">
            <PagedRecords rows={shown} as="li" label="withdrawals" reveal={(w) => w.id === wanted}>{(page) => page.map((w) => <WithdrawalRow key={w.id} w={w} open={open === w.id} busy={busy} onToggle={() => setOpen(open === w.id ? null : w.id)}
              onCheck={() => void act(() => check({ data: { id: w.id } }))}
              onNotSent={() => { const reason = askNote(`Record ${money(w.amountCents)} as NOT SENT?\nThe provider is checked first; this is refused if any bank payout or transfer may belong to it. No money moves and the original record is kept.\n\nReason (at least 10 characters):`, 10); if (reason) void act(() => notSent({ data: { id: w.id, reason } })); }}
              onReview={(id) => markReviewed("sending", String(id))} />)}</PagedRecords>
            {!shown.length && <EmptyPanel compact title="No withdrawals match" />}
          </ul>
        </Panel>

        <Panel title="Seller payment accounts — payout control">
          <p className="mb-3 text-xs text-muted-foreground">"Controlled" means the provider pays this account's balance only when PullBid Live asks. Anything else is paid by the provider on its own schedule, outside the release rules.</p>
          <ul className="space-y-2">
            <PagedRecords rows={data.control} as="li" label="accounts">{(page) => page.map((c) => <li key={`${c.environment}:${c.account}`} className="rounded-lg border border-border p-3 text-sm">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                <div className="min-w-0"><p className="truncate font-semibold">{c.seller ? `@${c.seller}` : "No seller on record"}</p><p className="truncate text-xs text-muted-foreground">{c.account} · {c.environment} · {c.type ?? "unknown"} · {c.country ?? "—"}</p></div>
                <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-bold ${c.status === "controlled" ? "border-gold/60 text-gold" : "border-destructive/60 text-destructive"}`}>{c.status === "controlled" ? "Controlled" : "Not controlled"}</span>
              </div>
              <p className="mt-1 text-xs">Schedule: <span className="font-semibold">{c.interval ?? "unknown"}</span> · Bank payouts {c.payoutsEnabled ? "enabled" : "not enabled"} · Provider balance {money(c.availableCents)} available, {money(c.pendingCents)} pending · checked {when(c.observedAt)}</p>
              {c.reasons.length > 0 && <p className="mt-1 text-xs text-destructive">{c.reasons.map((r) => CONTROL_REASON_LABEL[r] ?? r).join(" · ")}</p>}
            </li>)}</PagedRecords>
            {!data.control.length && <EmptyPanel compact title="No seller account has been checked yet">The payout-control check has not run on these records.</EmptyPanel>}
          </ul>
          {data.controlEvents.length > 0 && <div className="mt-4"><p className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">Payout control history</p>
            <ul className="space-y-1 text-xs"><PagedRecords rows={data.controlEvents} as="li" label="changes">{(page) => page.map((e) => <li key={e.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <span className={`min-w-0 break-words ${e.alert ? "text-destructive" : ""}`}>{when(e.at)} · {e.account} · {e.event.replace(/_/g, " ")}{e.payoutId ? ` · ${e.payoutId}` : ""}{e.details["amount_cents"] != null ? ` · ${money(Number(e.details["amount_cents"]))}` : ""}{e.details["interval"] ? ` · schedule ${e.details["interval"]}` : ""}</span>
              {e.alert && (e.reviewed ? <span className="text-muted-foreground">Reviewed</span> : <button type="button" disabled={busy} onClick={() => markReviewed("control", String(e.id))} className="min-h-9 rounded-md border border-input px-2 font-semibold">Mark reviewed</button>)}
            </li>)}</PagedRecords></ul></div>}
        </Panel>

        <Panel title="Reconciliation">
          {data.reconciliation ? <ul className="space-y-1 text-sm">
            {Object.entries(RECON_LABEL).map(([k, label]) => { const n = data.reconciliation?.[k] ?? 0; return <li key={k} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3"><span className="min-w-0">{label}</span><span className={`font-bold ${n ? "text-destructive" : "text-muted-foreground"}`}>{n}</span></li>; })}
            <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-t border-border pt-1"><span>In progress</span><span className="font-bold">{money(data.reconciliation["in_progress_cents"] ?? 0)}</span></li>
            <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-3"><span>Paid, bank confirmed</span><span className="font-bold">{money(data.reconciliation["paid_cents"] ?? 0)}</span></li>
          </ul> : <p className="text-sm text-muted-foreground">The reconciliation could not be read.</p>}
        </Panel>

        <Panel title="Alerts">
          <ul className="space-y-2 text-sm">
            <PagedRecords rows={data.alerts} as="li" label="alerts">{(page) => page.map((a) => <li key={a.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 rounded-lg border border-border p-3">
              <div className="min-w-0"><p className="font-semibold">{a.kind.replace(/_/g, " ")}{a.amountCents != null ? ` · ${money(a.amountCents)}` : ""}</p>
                <p className="break-words text-xs text-muted-foreground">{when(a.at)} · {a.severity}{a.details["account"] ? ` · ${String(a.details["account"])}` : ""}{a.details["payout"] ? ` · ${String(a.details["payout"])}` : ""}</p></div>
              {a.reviewed || a.resolvedAt ? <span className="text-xs text-muted-foreground">Reviewed</span> : <button type="button" disabled={busy} onClick={() => markReviewed("integrity", a.id)} className="min-h-9 rounded-md border border-input px-2 text-xs font-semibold">Mark reviewed</button>}
            </li>)}</PagedRecords>
            {!data.alerts.length && <EmptyPanel compact title="No alerts" />}
          </ul>
        </Panel>
      </>}
  </section></AppShell>;
}

function WithdrawalRow({ w, open, busy, onToggle, onCheck, onNotSent, onReview }: { w: MonitorWithdrawal; open: boolean; busy: boolean; onToggle: () => void; onCheck: () => void; onNotSent: () => void; onReview: (id: number) => void }) {
  const s = w.sending;
  return <li id={`withdrawal-${w.id}`} className="pb-panel min-w-0 p-4" data-testid="withdrawal-row">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
      <div className="min-w-0"><p className="font-semibold">{money(w.amountCents)} <span className="font-normal text-muted-foreground">· {w.seller ? `@${w.seller}` : "seller"}</span></p>
        <p className="text-xs text-muted-foreground">Requested {when(w.requestedAt)} · {AGING_LABEL[w.aging]}</p></div>
      <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-bold ${TONE[w.state]}`}>{MONITOR_STATE_LABEL[w.state]}</span>
    </div>
    {w.flags.length > 0 && <ul className="mt-2 space-y-0.5 text-sm text-destructive">{w.flags.map((f) => <li key={f}>⚠ {MONITOR_FLAG_LABEL[f]}</li>)}</ul>}
    {w.failureReason && <p className="mt-1 text-sm text-muted-foreground">Reason: {w.failureReason}</p>}
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" onClick={onToggle} aria-expanded={open} className="min-h-10 rounded-md border border-input px-3 text-sm font-semibold">{open ? "Hide details" : "Details and history"}</button>
      {w.actions.includes("check_with_provider") && <button type="button" disabled={busy} onClick={onCheck} className="min-h-10 rounded-md border border-primary/60 px-3 text-sm font-semibold text-primary">Check with the provider</button>}
      {w.actions.includes("record_not_sent") && <button type="button" disabled={busy} onClick={onNotSent} className="min-h-10 rounded-md border border-highlight/60 px-3 text-sm font-semibold text-highlight">Record as not sent…</button>}
    </div>
    {open && <div className="mt-3 space-y-2 border-t border-border pt-3 text-xs">
      <p className="break-all">Withdrawal {w.id} · record status {w.status}{w.providerRef ? ` · provider reference ${w.providerRef}` : " · no provider reference"}</p>
      {s ? <p className="break-all">Sending: {s.state}{s.providerStatus ? ` (provider says ${s.providerStatus})` : ""} · {money(s.amountCents)} · account {s.account} · bank ending {s.destinationLast4 ?? "—"} · payout {s.providerPayoutId ?? "none yet"} · attempts {s.attempts} · {s.environment}
        <br />Started {when(s.startedAt)} · accepted {when(s.submittedAt)} · paid {when(s.paidAt)} · failed {when(s.failedAt)} · returned {when(s.returnedAt)}{s.lastError ? ` · last error: ${s.lastError}` : ""}<br />Retry key {s.retryKey}</p>
        : <p>No sending record: nothing was ever handed to the payment provider for this withdrawal.</p>}
      <p className="font-bold uppercase tracking-[0.12em] text-muted-foreground">History</p>
      <ul className="space-y-1">{w.history.map((h) => <li key={h.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <span className={`min-w-0 break-words ${h.alert ? "text-destructive" : ""}`}>{when(h.at)} · {h.event.replace(/_/g, " ")}{h.from || h.to ? ` (${h.from ?? "—"} → ${h.to ?? "—"})` : ""}{h.details["reason"] ? ` · ${String(h.details["reason"])}` : ""}</span>
        {h.alert && (h.reviewed ? <span className="text-muted-foreground">Reviewed</span> : <button type="button" disabled={busy} onClick={() => onReview(h.id)} className="min-h-9 rounded-md border border-input px-2 font-semibold">Mark reviewed</button>)}
      </li>)}{!w.history.length && <li className="text-muted-foreground">No history recorded.</li>}</ul>
    </div>}
  </li>;
}
