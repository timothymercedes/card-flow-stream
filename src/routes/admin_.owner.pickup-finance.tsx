import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Landmark } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { EmptyPanel, MetricCard, PageTitle, Panel } from "@/components/PageKit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ProgrammeNotice, SimpleTable, StaffCodePrompt, shortId, useRun, useServerLoad, when } from "@/components/pickup/PickupKit";
import { useAuth } from "@/hooks/useAuth";
import { getPickupOwnerFinanceFn, recordFundOutflowFn, setPickupSettingsFn } from "@/lib/pickupCenter.functions";
import { DEBT_LABELS, FUND_LABELS, money, type OwnerFinanceView } from "@/lib/pickupCenter";
import { getPickupSalesFn } from "@/lib/pickupCheckout.functions";
import { PickupPaymentRelease } from "@/components/pickup/PickupPaymentRelease";
import { getShippingRecoveryFn, setShippingRecoveryFn } from "@/lib/shippingRecovery.functions";

export const Route = createFileRoute("/admin_/owner/pickup-finance")({
  validateSearch: (s: Record<string, unknown>): { view?: string } => (typeof s["view"] === "string" ? { view: s["view"] } : {}),
  component: PickupFinance,
  head: () => ({ meta: [
    { title: "Verification Fund and Pickup Finance — PullBid Live" }, { name: "description", content: "Owner-only Verification Fund, seller debt, compensation liability and Local Pickup protection figures." },
    { property: "og:title", content: "Pickup Finance — PullBid Live" }, { property: "og:description", content: "Owner-only finance dashboards for protected Local Pickup." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
});

const VIEWS: [string, string][] = [["fund", "Verification Fund"], ["shipping", "Shipping Reserve"], ["debt", "Seller Debt"], ["liability", "Compensation Liability"], ["protection", "Local Pickup Protection"], ["sales", "Pickup Sales and Tax"]];
const SETTINGS: [string, string][] = [
  ["fee_bps", "Buyer protection fee rate (200 = 2%)"], ["fee_cap_cents", "Buyer protection fee cap, in cents"], ["no_show_bps", "No-show penalty rate (500 = 5%)"], ["no_show_cap_cents", "No-show penalty cap, in cents"],
  ["compensation_bps", "Share of a collected penalty to the affected member (8000 = 80%)"], ["seller_verification_fee_cents", "Seller verification fee, in cents"], ["seller_verification_threshold_cents", "Shipped + Live sales before the seller fee, in cents"],
  ["arrival_radius_ft", "Arrival distance, feet"], ["departure_radius_ft", "Departure distance, feet"], ["max_accuracy_m", "Location accuracy needed, metres"], ["max_reading_age_s", "Oldest location reading accepted, seconds"],
  ["early_checkin_minutes", "Check-in opens this many minutes early"], ["grace_minutes", "Grace period, minutes"], ["coordination_minutes", "\"Can't find each other\" extension, minutes"], ["address_release_minutes", "Address shown this many minutes before"],
  ["schedule_days", "Days to complete a pickup"], ["max_extension_days", "Days allowed when both agree"], ["reschedule_notice_hours", "Notice needed to reschedule, hours"], ["no_show_response_hours", "Time to answer a no-show report, hours"],
  ["rejection_response_hours", "Time to answer a rejection, hours"], ["strike_limit", "Strikes before suspension"], ["code_ttl_minutes", "Handover code lifetime, minutes"], ["payout_hours", "Hours from handover until earnings are eligible"],
];

function FundOutflow({ onDone }: { onDone: () => void }) {
  const record = useServerFn(recordFundOutflowFn);
  const { busy, run } = useRun(onDone);
  const [kind, setKind] = useState<"provider_expense" | "owner_withdrawal">("provider_expense");
  const [amount, setAmount] = useState(""); const [note, setNote] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const cents = Math.round(Number(amount) * 100);
  return (
    <div className="grid gap-2 sm:grid-cols-[auto_8rem_minmax(0,1fr)_auto]">
      <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} aria-label="Entry type">
        <option value="provider_expense">Identity provider bill paid</option><option value="owner_withdrawal">Owner withdrawal</option>
      </select>
      <Input inputMode="decimal" placeholder="Amount $" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount in dollars" />
      <Input placeholder="Note (invoice or bank reference)" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
      <Button disabled={busy || !(cents > 0) || note.trim().length < 5} onClick={async () => { if (await run(() => record({ data: { kind, cents, note, key } }), "Recorded.")) { setAmount(""); setNote(""); setKey(crypto.randomUUID()); } }}>Record</Button>
    </div>
  );
}
function SettingsEditor({ d, onDone }: { d: OwnerFinanceView; onDone: () => void }) {
  const save = useServerFn(setPickupSettingsFn);
  const { busy, run } = useRun(onDone);
  const [field, setField] = useState(SETTINGS[0]![0]); const [value, setValue] = useState(""); const [reason, setReason] = useState("");
  const on = d.settings["enabled"] === true;
  return (
    <div className="space-y-3">
      <SimpleTable rows={SETTINGS} rowKey={(s) => s[0]} empty="" columns={[{ head: "Setting", cell: (s) => s[1] }, { head: "Now", right: true, cell: (s) => String(d.settings[s[0]] ?? "—") }]} />
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_7rem]">
        <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={field} onChange={(e) => setField(e.target.value)} aria-label="Setting to change">{SETTINGS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select>
        <Input inputMode="numeric" placeholder="New value" value={value} onChange={(e) => setValue(e.target.value)} aria-label="New value" />
      </div>
      <Input placeholder="Reason (kept in the permanent history)" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} aria-label="Reason" />
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || reason.trim().length < 5 || !/^\d+$/.test(value)} onClick={() => run(() => save({ data: { patch: { [field]: Number(value) }, reason } }), "Setting saved.")}>Save this setting</Button>
        <Button variant="outline" disabled={busy || reason.trim().length < 5} onClick={() => run(() => save({ data: { patch: { enabled: !on }, reason } }), on ? "Local Pickup protection switched off." : "Local Pickup protection switched on.")}>{on ? "Switch the programme off" : "Switch the programme on"}</Button>
      </div>
      <SimpleTable rows={d.settingsHistory} rowKey={(h) => h.id} empty="No changes recorded." columns={[{ head: "When", cell: (h) => when(h.createdAt) }, { head: "Changed", cell: (h) => h.changed.join(", ") || "—" }, { head: "Reason", cell: (h) => h.reason }]} />
    </div>
  );
}

function PickupSales() {
  const read = useServerFn(getPickupSalesFn);
  const { data, failed } = useServerLoad(() => read(), true);
  if (data === undefined) return <EmptyPanel compact role="status" tone={failed ? "error" : "primary"} title={failed ? "Couldn't load pickup sales" : "Loading…"} />;
  const envs = Array.from(new Set([...Object.keys(data?.sales ?? {}), ...Object.keys(data?.tax ?? {})]));
  if (!data || (!data.sales && !data.tax)) return <EmptyPanel compact icon={Landmark} title="Pickup sales records are not available yet">They appear once Local Pickup checkout is installed.</EmptyPanel>;
  if (!envs.length) return <EmptyPanel compact icon={Landmark} title="No paid pickup sales yet" />;
  return (
    <div className="space-y-4">
      {envs.map((env) => { const s = data.sales?.[env]; const x = data.tax?.[env]; return (
        <Panel key={env} title={env === "live" ? "Real payments" : "Test payments (no real money)"}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MetricCard label="Paid pickup sales" value={s ? s.orders : null} /><MetricCard label="Item sales" value={s ? money(s.merchandiseCents - s.refundedMerchandiseCents) : null} hint={s && s.refundedMerchandiseCents > 0 ? `${money(s.refundedMerchandiseCents)} refunded` : undefined} />
            <MetricCard tone="gold" label="PullBid Live commission" value={s ? money(s.commissionCents) : null} /><MetricCard label="Seller earnings" value={s ? money(s.sellerEarningsCents) : null} />
            <MetricCard label="Card processing paid by buyers" value={s ? money(s.processingFeeCents - s.refundedProcessingCents) : null} /><MetricCard label="Protection fees (in the Verification Fund)" value={s ? money(s.protectionFeeCents - s.refundedFeeCents) : null} hint="Recorded apart from commission" />
            <MetricCard label="Paid with wallet credit" value={s ? money(s.creditAppliedCents - s.restoredCreditCents) : null} hint={s && s.restoredCreditCents > 0 ? `${money(s.restoredCreditCents)} returned to wallets` : undefined} /><MetricCard label="Paid by card" value={s ? money(s.cardCents) : null} />
            <MetricCard label="Sales tax collected" value={x ? money(x.collectedCents) : null} /><MetricCard label="Sales tax held for the tax authority" value={x ? money(x.heldCents) : null} hint={x && x.refundedCents > 0 ? `${money(x.refundedCents)} returned to buyers` : undefined} />
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Sales tax is never earnings or revenue. Commission shown is before any refund adjustment decided by staff.</p>
        </Panel>); })}
    </div>
  );
}

function ShippingRecovery() {
  const read = useServerFn(getShippingRecoveryFn), save = useServerFn(setShippingRecoveryFn);
  const { data, failed, reload } = useServerLoad(() => read(), true);
  const [on, setOn] = useState<boolean | null>(null);
  const [hours, setHours] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const reconciliation = <p className="text-sm text-muted-foreground">Shipment-by-shipment figures (what buyers paid for shipping against what each label cost, by division) are in <Link to="/admin/finance" className="font-semibold text-primary">Owner finance</Link> under Shipping Reserve.</p>;
  if (data === undefined) return <EmptyPanel compact role="status" tone={failed ? "error" : "primary"} title={failed ? "Couldn't load shipping recovery" : "Loading…"} />;
  if (!data || !data.installed) return <EmptyPanel icon={Landmark} tone="gold" title="Shipping shortfall recovery is not installed yet">Its records and switch appear here once the prepared package is applied. Nothing is being recovered from sellers for shipping today.<span className="mt-2 block">{reconciliation}</span></EmptyPanel>;
  const t = data.totals, enabled = on ?? data.enabled, h = hours ?? String(data.disputeWindowHours), hoursN = Number(h);
  const valid = /^\d{1,3}$/.test(h) && hoursN <= 720, changed = enabled !== data.enabled || hoursN !== data.disputeWindowHours;
  async function submit() {
    setBusy(true); setNote(null);
    try {
      const r = await save({ data: { enabled, disputeWindowHours: hoursN } });
      if (r.ok) { setNote({ ok: true, text: "Saved." }); setOn(null); setHours(null); reload(); } else setNote({ ok: false, text: r.error });
    } catch { setNote({ ok: false, text: "That change was not saved. Nothing was changed." }); }
    finally { setBusy(false); }
  }
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <MetricCard tone="gold" label="Still owed by sellers" value={money(t.stillOwedCents)} /><MetricCard label="Added to Amounts Owed" value={money(t.postedCents)} /><MetricCard label="Taken back off" value={money(t.reducedCents)} hint="Disputes, reviews, label refunds" />
        <MetricCard label="Recovered from earnings" value={money(t.recoveredCents)} /><MetricCard label="Returned to sellers" value={money(t.returnedOffsetCents + t.returnedCreditCents)} hint={`${money(t.returnedOffsetCents)} reduced the same seller's other shipping amounts; ${money(t.returnedCreditCents)} added to earnings`} />{t.returnDueCents > 0 && <MetricCard label="Due back, needs review" value={money(t.returnDueCents)} hint="Recorded before automatic returns" />}
      </div>
      {!data.complete && <p role="status" className="text-xs text-muted-foreground">These figures cover the most recent records only.</p>}
      <Panel title="Recovery switch">
        <p className="text-sm text-muted-foreground">{data.enabled ? "On" : "Off"} · {data.environment === "test" ? "test labels only" : "real labels"} · sellers have {data.disputeWindowHours} hours to dispute before an amount is owed.{data.updatedAt ? ` Last changed ${when(data.updatedAt)}.` : ""}</p>
        {data.canChange ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-[auto_auto_auto] sm:items-end sm:justify-start">
            <label className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 text-sm"><input type="checkbox" checked={enabled} onChange={(e) => setOn(e.target.checked)} /><span>Recover confirmed shipping shortfalls from seller earnings</span></label>
            <label className="text-sm"><span className="block text-xs text-muted-foreground">Dispute time, in hours (0 to 720)</span><Input className="w-28" inputMode="numeric" value={h} onChange={(e) => setHours(e.target.value)} /></label>
            <Button size="sm" disabled={busy || !valid || !changed} onClick={submit}>Save</Button>
          </div>
        ) : <p className="mt-2 text-xs text-muted-foreground">Only the Owner can change these settings.</p>}
        {note && <p role={note.ok ? "status" : "alert"} className={`mt-2 text-sm ${note.ok ? "text-muted-foreground" : "text-destructive"}`}>{note.text}</p>}
      </Panel>
      <Panel title="Changes to these settings"><SimpleTable rows={data.history} rowKey={(r) => r.id} empty="No changes recorded." columns={[
        { head: "Date", cell: (r) => when(r.changedAt) }, { head: "Recovery", cell: (r) => (r.enabled ? "On" : "Off") }, { head: "Dispute time", right: true, cell: (r) => `${r.disputeWindowHours} h` },
      ]} /></Panel>
      {reconciliation}
    </div>
  );
}

function PickupFinance() {
  const { user, loading } = useAuth();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const read = useServerFn(getPickupOwnerFinanceFn);
  const { data: d, failed, needsStaffCode, reload } = useServerLoad(() => read(), !!user);
  const view = VIEWS.some(([k]) => k === search.view) ? search.view! : "fund";
  const known = !!d?.state.installed;
  const f = (k: string) => (known ? money(d?.fund[k]) : null);
  const t = (k: string) => (known ? money(d?.totals[k]) : null);
  const c = (k: string) => (known ? d?.totals[k] ?? null : null);
  return (
    <AppShell>
      <section className="mx-auto max-w-7xl space-y-5 px-4 py-6">
        <Link to="/admin/finance" className="text-sm text-primary">Owner finance</Link>
        <PageTitle icon={Landmark} tone="gold" title="Verification Fund and Pickup Finance" subtitle="Confidential. These are records of money PullBid Live holds or is owed; a ledger is not a bank account, and withdrawals are recorded here after you move the money." />
        {!user ? <EmptyPanel title={loading ? "Loading…" : "Sign in as the Owner"} />
          : d === null ? <p role="alert" className="pb-panel p-6 text-sm">These dashboards are available to the platform Owner only.</p>
          : !d && needsStaffCode ? <StaffCodePrompt onRetry={reload} />
          : !d ? <EmptyPanel compact role="status" tone={failed ? "error" : "primary"} title={failed ? "Couldn't load the figures" : "Loading…"} /> : (
          <>
            <ProgrammeNotice state={d.state} />
            <Tabs value={view} onValueChange={(v) => navigate({ to: ".", search: { view: v }, replace: true })}>
              <TabsList className="flex h-auto flex-wrap justify-start">{VIEWS.map(([k, label]) => <TabsTrigger key={k} value={k}>{label}</TabsTrigger>)}</TabsList>
              <TabsContent value="fund" className="space-y-4">
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <MetricCard tone="gold" label="Fund balance" value={f("balance_cents")} /><MetricCard label="Seller verification fees collected" value={f("seller_fees_cents")} />
                  <MetricCard label="Pickup protection fees" value={f("protection_fees_cents")} /><MetricCard label="Protection fees refunded" value={f("refunded_cents")} />
                  <MetricCard label="Counted toward penalties" value={f("reclassified_cents")} /><MetricCard label="Identity provider bills" value={f("provider_expenses_cents")} /><MetricCard label="Owner withdrawals" value={f("withdrawn_cents")} />
                </div>
                {known && <Panel title="Record a provider bill or a withdrawal"><FundOutflow onDone={reload} /></Panel>}
                <Panel title="Fund history"><SimpleTable rows={d.fundEntries} rowKey={(e) => e.id} empty="No entries." columns={[
                  { head: "Date", cell: (e) => when(e.createdAt) }, { head: "Entry", cell: (e) => FUND_LABELS[e.kind] ?? e.kind }, { head: "Order", cell: (e) => shortId(e.orderId) }, { head: "Note", cell: (e) => e.note ?? "—" }, { head: "Amount", right: true, cell: (e) => money(e.amountCents) },
                ]} /></Panel>
              </TabsContent>
              <TabsContent value="shipping"><ShippingRecovery /></TabsContent>
              <TabsContent value="debt" className="space-y-4">
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <MetricCard tone="gold" label="Owed by sellers now" value={t("debt_open_cents")} /><MetricCard label="Assessed in total" value={t("debt_assessed_cents")} /><MetricCard label="Recovered from earnings" value={t("debt_recovered_cents")} /><MetricCard label="Sellers who owe" value={c("debt_sellers")} />
                </div>
                <Panel title="By type"><SimpleTable rows={Object.entries(d.debtByKind)} rowKey={(r) => r[0]} empty="No seller debt." columns={[
                  { head: "Type", cell: (r) => DEBT_LABELS[r[0]] ?? r[0] }, { head: "Assessed", right: true, cell: (r) => money(r[1].assessedCents) }, { head: "Recovered", right: true, cell: (r) => money(r[1].recoveredCents) }, { head: "Still owed", right: true, cell: (r) => money(r[1].assessedCents - r[1].recoveredCents) },
                ]} /></Panel>
              </TabsContent>
              <TabsContent value="liability">
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                  <MetricCard tone="gold" label="Credit members can spend" value={t("wallet_available_cents")} /><MetricCard label="Held for purchases and bids" value={t("wallet_reserved_cents")} /><MetricCard label="Credited in total" value={t("wallet_credited_cents")} hint="Always equal to compensation from collected penalties" />
                  <MetricCard label="Spent on purchases" value={t("wallet_redeemed_cents")} /><MetricCard label="Restored after refunds" value={t("wallet_restored_cents")} /><MetricCard label="Members with credit history" value={c("wallet_members")} />
                </div>
              </TabsContent>
              <TabsContent value="protection" className="space-y-4">
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <MetricCard label="Protected pickups" value={c("pickups_total")} /><MetricCard label="Completed" value={c("pickups_completed")} /><MetricCard label="On hold" value={c("pickups_on_hold")} /><MetricCard label="Open cases" value={c("cases_open")} />
                  <MetricCard label="Penalties assessed" value={t("penalties_assessed_cents")} /><MetricCard label="Penalties collected" value={t("penalties_collected_cents")} /><MetricCard label="Paid to affected members" value={t("penalties_compensated_cents")} /><MetricCard tone="gold" label="PullBid Live revenue" value={t("penalties_revenue_cents")} />
                </div>
                {known ? <Panel title="Programme settings (Owner only)"><SettingsEditor d={d} onDone={reload} /></Panel> : null}
                <Link to="/admin/pickup-protection" className="inline-block text-sm text-primary">Open the Pickup Protection Center</Link>
              </TabsContent>
              <TabsContent value="sales" className="space-y-4"><PickupPaymentRelease /><PickupSales /></TabsContent>
            </Tabs>
          </>
        )}
      </section>
    </AppShell>
  );
}
