import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FlaskConical, OctagonX } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollStrip } from "@/components/ScrollStrip";
import { getProductionTesting, updateProductionTesting, type ProductionTransaction } from "@/lib/productionTesting.functions";
import { setLiveTestAccount } from "@/lib/liveTestAccounts.functions";
import { centsFromDollars, productionLimitsProblem, REAL_PAYMENT_WARNING } from "@/lib/productionTesting";
import { easternStamp } from "@/lib/contentArchiveAdmin";

export const Route = createFileRoute("/admin_/owner/production-testing")({
  component: ProductionTesting,
  head: () => ({ meta: [
    { title: "Production Testing Center — PullBid Live" }, { name: "description", content: "Owner-only controls for restricted real-money testing before launch." },
    { property: "og:title", content: "Production Testing Center — PullBid Live" }, { property: "og:description", content: "Owner-only production testing controls." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
});

const money = (c: number | null | undefined) => (c == null ? "—" : `$${(c / 100).toFixed(2)}`);
const STATE: Record<ProductionTransaction["state"], [string, string]> = {
  paid: ["Paid (real charge)", "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"], refunded: ["Refunded", "bg-amber-500/15 text-amber-600 dark:text-amber-400"],
  awaiting_payment: ["Checkout open, not paid", "bg-primary/15 text-primary"], not_started: ["Not started", "bg-muted text-muted-foreground"], abandoned: ["Abandoned, not paid", "bg-muted text-muted-foreground"],
};
const LIMITS = [["max_merch_cents", "Merchandise per transaction"], ["max_total_cents", "Total per checkout (with shipping and tax)"], ["daily_tester_cents", "Daily spending per tester"], ["overall_budget_cents", "Overall testing budget"]] as const;
const TABS = [["controls", "Controls"], ["testers", "Authorized testers"], ["transactions", "Transactions"], ["history", "Change history"]] as const;

function ProductionTesting() {
  const qc = useQueryClient();
  const load = useServerFn(getProductionTesting), update = useServerFn(updateProductionTesting), setTester = useServerFn(setLiveTestAccount);
  const q = useQuery({ queryKey: ["production-testing"], queryFn: () => load(), refetchInterval: 30_000, retry: false });
  const [tab, setTab] = useState<string>("controls"), [form, setForm] = useState<Record<string, string> | null>(null), [note, setNote] = useState(""), [account, setAccount] = useState(""), [confirmOn, setConfirmOn] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["production-testing"] });
  const change = useMutation({
    mutationFn: (input: { enabled?: boolean; note?: string; limits?: { max_merch_cents: number; max_total_cents: number; daily_tester_cents: number; overall_budget_cents: number } }) => update({ data: input }),
    onSuccess: (r) => { if (r.ok) { toast.success("Saved and recorded"); setForm(null); setNote(""); setConfirmOn(false); void refresh(); } else toast.error(r.message); },
    onError: () => toast.error("The change could not be saved. Nothing was changed."),
  });
  const tester = useMutation({
    mutationFn: (input: { account: string; on: boolean }) => setTester({ data: input }),
    onSuccess: (r, input) => {
      if (r.ok) { toast.success(input.on ? "Tester authorized" : "Tester removed"); setAccount(""); void refresh(); }
      else toast.error(r.reason === "limit" ? "The list is full (ten accounts). Remove one first." : r.reason === "not_staff" ? "Only Owner and Admin accounts can be authorized." : r.reason === "not_found" ? "No account has that username." : "Enter your staff access code first, then try again.");
    },
    onError: () => toast.error("The list could not be changed."),
  });

  const shell = (body: React.ReactNode) => <AppShell><section className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6">
    <Link to="/admin" className="text-sm text-primary">Owner Portal</Link>
    <h1 className="flex items-center gap-2 text-2xl font-black"><FlaskConical className="h-6 w-6 text-primary" aria-hidden />Production Testing Center</h1>
    <p className="max-w-3xl text-sm text-muted-foreground">Real, low-value purchases between you and the Admins you authorize, before launch. Regular members cannot make real payments while public sales are closed. Automatic seller payouts, public payments and supplier purchasing stay off whatever is set here.</p>
    {body}
  </section></AppShell>;

  if (q.isPending) return shell(<p role="status" className="text-sm text-muted-foreground">Loading…</p>);
  if (q.isError || !q.data) return shell(<p role="alert" className="text-sm text-destructive">The Production Testing Center could not be loaded.</p>);
  if (!q.data.ok) return shell(<div role="alert" className="rounded-xl border border-border bg-card p-4 text-sm">
    {q.data.reason === "code" ? <>Enter your personal staff access code in the <Link to="/admin" className="font-semibold text-primary underline">Owner Portal</Link>, then open this page again.</> : q.data.reason === "owner" ? "Only the Owner can open the Production Testing Center." : "The production testing records could not be read. Nothing was changed."}
  </div>);

  const d = q.data, s = d.settings;
  const values = form ?? Object.fromEntries(LIMITS.map(([k]) => [k, (s[k] / 100).toFixed(2)]));
  const parsed = Object.fromEntries(LIMITS.map(([k]) => [k, centsFromDollars(values[k] ?? "")])) as Record<(typeof LIMITS)[number][0], number | null>;
  const problem = LIMITS.some(([k]) => parsed[k] === null) ? "Enter each limit as a dollar amount, for example 25.00." : productionLimitsProblem(parsed as never);
  const labels = d.transactions.flatMap((t) => t.orders).reduce((sum, o) => sum + (o.labelCostCents ?? 0), 0);
  const paid = d.transactions.filter((t) => t.state === "paid" || t.state === "refunded");
  return shell(<>
    <div role="status" data-testid="production-testing-state" className={`rounded-xl border-2 p-4 ${s.enabled ? "border-destructive bg-destructive/10" : "border-border bg-card"}`}>
      <p className="text-lg font-black">{s.enabled ? "Production testing is ON" : "Production testing is OFF"}</p>
      <p className="mt-1 text-sm text-muted-foreground">{s.enabled ? `Authorized testers can make real purchases from each other on the published site. ${REAL_PAYMENT_WARNING}` : "No real test payment can start. Existing orders, refunds, tracking and records are not affected by this switch."}</p>
      <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
        <li>Payments on the address you are using now: <strong>{d.paymentModeHere === "live" ? "real" : d.paymentModeHere === "test" ? "test mode (previews never charge real money; real tests happen on the published site)" : "could not be determined"}</strong></li>
        <li>Public sales: <strong>{d.publicSalesOpen ? "open to everyone (this switch no longer limits who can pay)" : "closed to regular members"}</strong></li>
        <li>Shipping label key: <strong>{d.carrierKey === "live" ? "real labels (each label is charged to your postage account)" : d.carrierKey === "test" ? "test labels only (no real label or tracking)" : d.carrierKey === "missing" ? "not installed" : "mode could not be read"}</strong></li>
      </ul>
    </div>
    <ScrollStrip label="Production testing sections" items={TABS.map(([key, label]) => ({ key, label }))} current={tab} onPick={setTab}>
      <div role="tablist" aria-label="Production testing sections" className="flex gap-2">{TABS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`min-h-10 shrink-0 rounded-full px-4 text-sm font-bold ${tab === k ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"}`}>{label}</button>)}</div>
    </ScrollStrip>

    {tab === "controls" && <div className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-xl border border-border bg-card p-4">
        <h2 className="font-bold">Switch</h2>
        {s.enabled ? (<>
          <p className="mt-1 text-sm text-muted-foreground">Stopping takes effect at once for new payments. Orders already paid continue normally: fulfillment, tracking, refunds and records.</p>
          <Button type="button" variant="destructive" className="mt-3 min-h-11" disabled={change.isPending} onClick={() => change.mutate({ enabled: false, note: note || "Owner stopped production testing" })}><OctagonX className="h-4 w-4" aria-hidden />Stop new production test transactions</Button>
        </>) : (<>
          <p className="mt-1 text-sm text-muted-foreground">Switching on lets the authorized testers below charge real cards within the limits. It does not open payments to the public, start payouts or buy anything from suppliers.</p>
          <label className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 text-sm"><input type="checkbox" className="mt-1 h-4 w-4" checked={confirmOn} onChange={(e) => setConfirmOn(e.target.checked)} /><span>I understand that real money will be charged to the testers' cards and real shipping labels cost real money.</span></label>
          <Button type="button" className="mt-3 min-h-11" disabled={!confirmOn || change.isPending} onClick={() => change.mutate({ enabled: true, note: note || "Owner switched production testing on" })}>Switch production testing on</Button>
        </>)}
        <label className="mt-3 block text-xs font-bold">Note for the history (optional)<Input className="mt-1" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      <form className="rounded-xl border border-border bg-card p-4" onSubmit={(e) => { e.preventDefault(); if (!problem) change.mutate({ limits: parsed as never, note: note || "Owner changed the limits" }); }}>
        <h2 className="font-bold">Limits</h2>
        <p className="mt-1 text-sm text-muted-foreground">Checked on the server for every payment, one request at a time, so two payments at the same moment cannot pass a limit together.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">{LIMITS.map(([k, label]) => <label key={k} className="text-xs font-bold">{label}<div className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-1"><span aria-hidden>$</span><Input inputMode="decimal" value={values[k] ?? ""} onChange={(e) => setForm({ ...values, [k]: e.target.value })} aria-label={`${label} in dollars`} /></div></label>)}</div>
        {form && problem && <p role="alert" className="mt-2 text-sm text-destructive">{problem}</p>}
        <div className="mt-3 flex flex-wrap gap-2"><Button type="submit" className="min-h-11" disabled={!form || !!problem || change.isPending}>Save limits</Button>{form && <Button type="button" variant="outline" className="min-h-11" onClick={() => setForm(null)}>Discard</Button>}</div>
      </form>
      <div className="grid grid-cols-2 gap-3 lg:col-span-2 lg:grid-cols-4">
        {[["Used of overall budget", `${money(d.usedOverallCents)} of ${money(s.overall_budget_cents)}`], ["Real test payments", String(paid.length)], ["Shipping labels bought", money(labels)], ["Authorized testers", String(d.testers.length)]].map(([label, value]) => <div key={label} className="rounded-xl border border-border bg-card p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-lg font-black tabular-nums">{value}</p></div>)}
      </div>
    </div>}

    {tab === "testers" && <div className="rounded-xl border border-border bg-card p-4">
      <h2 className="font-bold">Authorized testers</h2>
      <p className="mt-1 text-sm text-muted-foreground">Only Owner and Admin accounts. Both the buyer and the seller must be on this list, and nobody can buy from their own account. Each tester still completes Stripe verification and seller approval like any seller.</p>
      <form className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={(e) => { e.preventDefault(); if (account.trim()) tester.mutate({ account: account.trim(), on: true }); }}>
        <Input value={account} onChange={(e) => setAccount(e.target.value)} placeholder="@username of an Admin" aria-label="Username to authorize" maxLength={80} />
        <Button type="submit" className="min-h-10" disabled={!account.trim() || tester.isPending}>Authorize</Button>
      </form>
      {d.testers.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Nobody is authorized.</p> : <ul className="mt-3 divide-y divide-border">{d.testers.map((t) => <li key={t.user_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2 text-sm">
        <span className="min-w-0"><strong>@{t.username ?? t.user_id.slice(0, 8)}</strong> <span className="text-muted-foreground">· {t.staff_role ?? "no staff role now (cannot pay)"} · used today {money(t.usedTodayCents)} of {money(s.daily_tester_cents)}</span></span>
        <Button type="button" variant="outline" size="sm" disabled={tester.isPending} onClick={() => tester.mutate({ account: t.user_id, on: false })}>Remove</Button>
      </li>)}</ul>}
    </div>}

    {tab === "transactions" && <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Every real test payment and attempt. These orders are also in the normal order, tax and accounting records; this list is their separate testing classification.</p>
      {d.transactions.length === 0 ? <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">No production test payment has been attempted.</p> : d.transactions.map((t) => <article key={t.id} className="rounded-xl border border-border bg-card p-4 text-sm">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
          <p className="min-w-0"><strong>@{t.buyer ?? "?"}</strong> bought from <strong>@{t.seller ?? "?"}</strong> · {t.kind === "live_auction" ? "Live Auction" : "Marketplace"}<span className="block text-xs text-muted-foreground">{easternStamp(t.createdAt)}</span></p>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${STATE[t.state][1]}`}>{STATE[t.state][0]}</span>
        </div>
        <p className="mt-2 tabular-nums">Merchandise {money(t.merchCents)} · Checkout total {money(t.totalCents)}</p>
        <ul className="mt-2 space-y-1 text-xs text-muted-foreground">{t.orders.map((o) => <li key={o.id} className="break-words">Order {o.number ?? o.id.slice(0, 8)} · {o.title} · payment {o.paymentStatus} · tax {money(o.taxCents)} · shipping {o.shippingStatus?.replace(/_/g, " ") ?? "—"}{o.tracking ? ` · tracking ${o.tracking}` : ""} · label {o.labelBought ? money(o.labelCostCents) : "not bought"}{o.refundedCents ? ` · refunded ${money(o.refundedCents)}` : ""} · payout {o.payoutPaid ? "paid" : "not paid (held)"}</li>)}</ul>
      </article>)}
    </div>}

    {tab === "history" && <div className="rounded-xl border border-border bg-card p-4">
      <h2 className="font-bold">Change history</h2>
      <p className="mt-1 text-sm text-muted-foreground">Every switch and limit change. It cannot be edited or removed.</p>
      {d.history.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No change yet. The starting limits are $25 merchandise, $50 per checkout, $100 per tester per day and $300 overall.</p> : <ul className="mt-3 divide-y divide-border text-sm">{d.history.map((h) => <li key={h.id} className="py-2">
        <strong>{h.enabled ? "On" : "Off"}</strong> · {money(h.max_merch_cents)} / {money(h.max_total_cents)} / {money(h.daily_tester_cents)} / {money(h.overall_budget_cents)}{h.note ? ` · ${h.note}` : ""}<span className="block text-xs text-muted-foreground">{easternStamp(h.created_at)} · @{h.actor ?? "owner"}</span>
      </li>)}</ul>}
    </div>}
  </>);
}
