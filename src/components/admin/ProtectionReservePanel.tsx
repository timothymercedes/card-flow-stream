import { PagedRecords } from '@/components/admin/ManagementKit';
import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Download, Loader2, ShieldCheck } from "lucide-react";
import { RESERVE_USE_CATEGORIES, bpsToPercent, percentToBps, reserveCsv, reserveEntryLabel } from "@/lib/protectionReserve";
import { getReserveOverview, reconcileReserve, recordReserveFunding, recordReserveUse, setReserveAllocation } from "@/lib/protectionReserve.functions";

type Loaded = Awaited<ReturnType<typeof getReserveOverview>>;
const money = (c: number | null | undefined) => (c == null ? "—" : `${c < 0 ? "-" : ""}$${(Math.abs(c) / 100).toFixed(2)}`);
const toCents = (v: string) => { const n = Math.round(Number(v) * 100); return Number.isFinite(n) ? n : NaN; };

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return <div className="pb-panel p-3"><p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{label}</p><p className="mt-1 text-xl font-black tabular-nums">{value}</p>{hint && <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>}</div>;
}

/** Owner only. Shows what the reserve should hold, what company money is really in it, and every movement. */
export function ProtectionReservePanel() {
  const load = useServerFn(getReserveOverview);
  const saveAllocation = useServerFn(setReserveAllocation), saveFunding = useServerFn(recordReserveFunding), saveUse = useServerFn(recordReserveUse), reconcile = useServerFn(reconcileReserve);
  const [data, setData] = useState<Loaded | "loading" | "forbidden">("loading");
  const [busy, setBusy] = useState(false);
  const [percent, setPercent] = useState(""); const [reason, setReason] = useState("");
  const [fundAmount, setFundAmount] = useState(""); const [fundRef, setFundRef] = useState("");
  const [useAmount, setUseAmount] = useState(""); const [useCategory, setUseCategory] = useState<(typeof RESERVE_USE_CATEGORIES)[number]["key"]>("chargeback"); const [useNote, setUseNote] = useState("");

  const refresh = useCallback(async () => {
    try {
      const r = await load();
      // A caller who is not signed in, or not the Owner, gets no reserve answer at all.
      if (!r || typeof r !== "object" || !("ok" in r) || (r.ok !== true && !("notEnabled" in r))) { setData("forbidden"); return; }
      setData(r); if (r.ok) setPercent(String(bpsToPercent(r.overview.allocation_bps)));
    }
    catch { setData("forbidden"); }
  }, [load]);
  useEffect(() => { void refresh(); }, [refresh]);

  async function run(action: () => Promise<{ ok: boolean; message: string }>) {
    setBusy(true);
    try { const r = await action(); if (r.ok) toast.success(r.message); else toast.error(r.message); }
    catch (e) { toast.error(e instanceof Error ? e.message : "That did not go through."); }
    finally { setBusy(false); void refresh(); }
  }

  if (data === "loading") return <div className="flex justify-center p-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading" /></div>;
  if (data === "forbidden") return <p role="alert" className="pb-panel p-6 text-sm">The Protection Reserve is available to the platform Owner only.</p>;
  if (!data.ok) return (
    <div className="pb-panel space-y-2 p-6 text-sm">
      <p className="font-bold">{data.notEnabled ? "The Protection Reserve is prepared but not switched on." : "The Protection Reserve could not be loaded."}</p>
      <p className="text-muted-foreground">{data.notEnabled ? "Its records, Owner-only protections and automatic 10% set-aside have been built and rehearsed on an isolated copy. They start working after you approve the database change. Until then nothing is set aside and no figure is shown, rather than a made-up balance." : data.message}</p>
    </div>
  );
  const o = data.overview;
  const exportCsv = () => { const url = URL.createObjectURL(new Blob([reserveCsv(data.entries)], { type: "text/csv" })); const a = document.createElement("a"); a.href = url; a.download = `protection-reserve-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(url); };

  return (
    <div className="space-y-5" data-testid="protection-reserve">
      {!o.active_from && <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">The reserve is not switched on yet. Nothing is set aside until you switch it on below; sales before that are never counted.</p>}
      {o.not_yet_funded_cents > 0 && <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm"><strong>{money(o.not_yet_funded_cents)}</strong> has been set aside on paper but not yet moved into the reserve account. Move it and record the transfer below so the reserve is backed by real funds.</p>}
      {o.commission_entries_missing > 0 && <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">{o.commission_entries_missing} commission entr{o.commission_entries_missing === 1 ? "y is" : "ies are"} missing from the reserve. <button type="button" disabled={busy} onClick={() => run(() => reconcile())} className="font-bold underline">Add them now</button></p>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Available (funded)" value={money(o.funded_cents)} hint="Company money actually in the reserve" />
        <Stat label="Should hold" value={money(o.accrued_cents)} hint="Set aside minus funds used" />
        <Stat label="Lifetime contributions" value={money(o.lifetime_contributions_cents)} />
        <Stat label="Lifetime funds used" value={money(o.lifetime_used_cents)} />
        <Stat label="Today" value={money(o.contributions_today_cents)} hint="Eastern Time" />
        <Stat label="This week" value={money(o.contributions_week_cents)} />
        <Stat label="This month" value={money(o.contributions_month_cents)} />
        <Stat label="This year" value={money(o.contributions_year_cents)} />
      </div>

      <section className="pb-panel p-4">
        <h2 className="text-sm font-extrabold">Losses covered</h2>
        <dl className="mt-2 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
          <div><dt className="text-xs text-muted-foreground">Refund-related</dt><dd className="font-bold tabular-nums">{money(o.used_refund_cents)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Chargebacks</dt><dd className="font-bold tabular-nums">{money(o.used_chargeback_cents)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Fraud</dt><dd className="font-bold tabular-nums">{money(o.used_fraud_cents)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Protection Program</dt><dd className="font-bold tabular-nums">{money(o.used_protection_program_cents)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Other</dt><dd className="font-bold tabular-nums">{money(o.used_other_cents)}</dd></div>
        </dl>
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <form className="pb-panel space-y-2 p-4" onSubmit={(e) => { e.preventDefault(); const bps = percentToBps(Number(percent)); if (!Number.isFinite(bps) || bps < 0 || bps > 10_000) return toast.error("Enter a percentage from 0 to 100."); void run(() => saveAllocation({ data: { bps, reason, switchOn: !o.active_from } })).then(() => setReason("")); }}>
          <h2 className="text-sm font-extrabold">Share of commission</h2>
          <p className="text-xs text-muted-foreground">Currently {bpsToPercent(o.allocation_bps)}% of PullBid Live's own earned commission. Never a buyer fee or a seller deduction. Changes apply to future sales only.</p>
          <label className="block text-xs font-bold">Percentage<input inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} className="mt-1 w-full rounded-lg bg-input px-3 py-2 text-sm" /></label>
          <label className="block text-xs font-bold">Reason for the change<input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className="mt-1 w-full rounded-lg bg-input px-3 py-2 text-sm" /></label>
          <button disabled={busy || reason.trim().length < 3} className="min-h-10 w-full rounded-lg bg-primary text-sm font-bold text-primary-foreground disabled:opacity-50">{o.active_from ? "Save percentage" : "Switch on and save"}</button>
        </form>

        <form className="pb-panel space-y-2 p-4" onSubmit={(e) => { e.preventDefault(); const cents = toCents(fundAmount); if (!Number.isFinite(cents) || cents === 0) return toast.error("Enter an amount. Use a minus sign to take money out."); void run(() => saveFunding({ data: { amountCents: cents, reference: fundRef } })).then(() => { setFundAmount(""); setFundRef(""); }); }}>
          <h2 className="text-sm font-extrabold">Record money moved</h2>
          <p className="text-xs text-muted-foreground">After you move company money into the reserve account, record it here with the bank or transfer reference.</p>
          <label className="block text-xs font-bold">Amount in dollars<input inputMode="decimal" value={fundAmount} onChange={(e) => setFundAmount(e.target.value)} className="mt-1 w-full rounded-lg bg-input px-3 py-2 text-sm" /></label>
          <label className="block text-xs font-bold">Bank or transfer reference<input value={fundRef} onChange={(e) => setFundRef(e.target.value)} maxLength={200} className="mt-1 w-full rounded-lg bg-input px-3 py-2 text-sm" /></label>
          <button disabled={busy || fundRef.trim().length < 3} className="min-h-10 w-full rounded-lg bg-primary text-sm font-bold text-primary-foreground disabled:opacity-50">Record</button>
        </form>

        <form className="pb-panel space-y-2 p-4" onSubmit={(e) => { e.preventDefault(); const cents = toCents(useAmount); if (!Number.isFinite(cents) || cents <= 0) return toast.error("Enter an amount above zero."); void run(() => saveUse({ data: { category: useCategory, amountCents: cents, note: useNote } })).then(() => { setUseAmount(""); setUseNote(""); }); }}>
          <h2 className="text-sm font-extrabold">Use reserve funds</h2>
          <p className="text-xs text-muted-foreground">Only money actually in the reserve can be used.</p>
          <label className="block text-xs font-bold">What it covers<select value={useCategory} onChange={(e) => setUseCategory(e.target.value as typeof useCategory)} className="mt-1 w-full rounded-lg bg-input px-3 py-2 text-sm">{RESERVE_USE_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></label>
          <label className="block text-xs font-bold">Amount in dollars<input inputMode="decimal" value={useAmount} onChange={(e) => setUseAmount(e.target.value)} className="mt-1 w-full rounded-lg bg-input px-3 py-2 text-sm" /></label>
          <label className="block text-xs font-bold">What happened (order, case, loss)<input value={useNote} onChange={(e) => setUseNote(e.target.value)} maxLength={500} className="mt-1 w-full rounded-lg bg-input px-3 py-2 text-sm" /></label>
          <button disabled={busy || useNote.trim().length < 3} className="min-h-10 w-full rounded-lg bg-destructive text-sm font-bold text-destructive-foreground disabled:opacity-50">Record use</button>
        </form>
      </div>

      <section className="pb-panel p-4">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <h2 className="truncate text-sm font-extrabold">Transaction and adjustment history</h2>
          <button type="button" onClick={exportCsv} disabled={!data.entries.length} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-bold disabled:opacity-50"><Download className="h-3.5 w-3.5" />Export</button>
        </div>
        {data.entries.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No entries yet.</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="text-muted-foreground"><tr><th className="py-1.5 pr-3">Date</th><th className="pr-3">Entry</th><th className="pr-3">Reserve</th><th className="pr-3">Funded money</th><th className="pr-3">Share</th><th>Details</th></tr></thead>
              <tbody>
                <PagedRecords rows={data.entries} as="tr" label="entries">{(page) => page.map((e) => (
                  <tr key={e.id} className="border-t border-border/60">
                    <td className="py-1.5 pr-3 tabular-nums">{new Date(e.created_at).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}</td>
                    <td className="pr-3 font-semibold">{reserveEntryLabel(e.entry_kind)}{e.category ? ` · ${e.category.replace("_", " ")}` : ""}</td>
                    <td className="pr-3 tabular-nums">{e.accrued_cents ? money(e.accrued_cents) : "—"}</td>
                    <td className="pr-3 tabular-nums">{e.funded_cents ? money(e.funded_cents) : "—"}</td>
                    <td className="pr-3">{e.allocation_bps == null ? "—" : `${bpsToPercent(e.allocation_bps)}%`}</td>
                    <td className="max-w-[18rem] truncate text-muted-foreground">{e.note ?? e.reference ?? (e.order_id ? `Order ${e.order_id.slice(0, 8)}` : "—")}</td>
                  </tr>
                ))}</PagedRecords>
              </tbody>
            </table>
          </div>
        )}
      </section>

      {data.history.length > 0 && (
        <section className="pb-panel p-4">
          <h2 className="text-sm font-extrabold">Setting changes</h2>
          <ul className="mt-2 space-y-1 text-xs"><PagedRecords rows={data.history} as="li" label="changes">{(page) => page.map((h) => <li key={h.id}><span className="tabular-nums text-muted-foreground">{new Date(h.changed_at).toLocaleDateString("en-US", { timeZone: "America/New_York" })}</span> · {h.old_bps == null ? "—" : `${bpsToPercent(h.old_bps)}%`} → {h.new_bps == null ? "—" : `${bpsToPercent(h.new_bps)}%`}{!h.old_active_from && h.new_active_from ? " · switched on" : ""} · {h.reason}</li>)}</PagedRecords></ul>
        </section>
      )}
      <p className="flex items-start gap-2 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />Reserve money is PullBid Live's own. It is kept apart from buyer payments, seller earnings, pending payouts, sales tax and operating revenue, and every entry is permanent.</p>
    </div>
  );
}
