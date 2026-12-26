import { PagedRecords } from '@/components/admin/ManagementKit';
import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { PackageCheck } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { PageTitle } from "@/components/PageKit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/useAuth";
import { formatCents } from "@/lib/bazaar";
import { EXCEPTION_NOTICE } from "@/lib/bazaarAutoFulfill";
import { automaticMargin, STAGE_LABEL, type FulfillmentView } from "@/lib/bazaarFulfillmentView";
import { checkBazaarSupplierCapability, getBazaarFulfillment, pauseBazaarFulfillment, resolveBazaarException, setBazaarFulfillment, setBazaarSupplierAutomation } from "@/lib/bazaarFulfillment.functions";

export const Route = createFileRoute("/admin_/owner/bazaar-fulfillment")({
  component: FulfillmentPage,
  head: () => ({ meta: [
    { title: "PB Bazaar Automatic Fulfillment — PullBid Live" }, { name: "description", content: "Owner-only control of automatic supplier buying for PB Bazaar: limits, pause, suppliers, money and exceptions." },
    { property: "og:title", content: "PB Bazaar Automatic Fulfillment" }, { property: "og:description", content: "Owner-only dashboard for automatic supplier fulfillment." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
});

type Live = Extract<FulfillmentView, { applied: true }>;
const dollars = (cents: number) => (cents / 100).toFixed(2);
const toCents = (v: string) => Math.round(Number(v) * 100);
const when = (iso: string) => (iso ? new Date(iso).toLocaleString() : "—");

function FulfillmentPage() {
  const { user, loading } = useAuth();
  const qc = useQueryClient();
  const read = useServerFn(getBazaarFulfillment);
  const view = useQuery({ queryKey: ["bz-fulfillment", user?.id], enabled: !!user, queryFn: () => read(), refetchInterval: 60_000 });
  const reload = () => void qc.invalidateQueries({ queryKey: ["bz-fulfillment"] });
  const d = view.data;
  return <AppShell><div className="mx-auto max-w-5xl space-y-5 px-3 py-5 sm:px-5">
    <Link to="/admin/bazaar-orders" className="text-sm text-primary">PB Bazaar orders</Link>
    <div className="pb-hero p-4 sm:p-5"><PageTitle icon={PackageCheck} tone="highlight" title={<>PB Bazaar automatic fulfillment</>} subtitle={<>After a customer pays, the supplier order is re-checked, placed and paid, and tracking is passed on. Your team hears only about exceptions. Real orders only; test orders are never bought.</>} /></div>
    {loading || (user && view.isLoading) ? <p>Loading…</p>
      : !user ? <Button asChild><Link to="/auth" search={{ returnTo: "/admin/owner/bazaar-fulfillment" }}>Sign in</Link></Button>
      : view.isError || !d ? <p role="alert">This page could not be loaded. Nothing was changed.</p>
      : !d.applied && d.reason === "owner_only" ? <p role="alert">Only the Owner can open this page.</p>
      : !d.applied ? <section className="pb-panel space-y-2 p-4" data-testid="fulfillment-not-applied"><h2 className="font-semibold">Not switched on yet</h2><p className="text-sm text-muted-foreground">Automatic fulfillment is built and rehearsed, and waits for your approval of its database change. Until then every paid PB Bazaar order waits for manual approval on the PB Bazaar orders page, exactly as today.</p></section>
      : <Dashboard d={d} reload={reload} />}
  </div></AppShell>;
}

function Dashboard({ d, reload }: { d: Live; reload: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const act = async (label: string, run: () => Promise<{ ok: true } | { ok: false; message: string }>, confirmText?: string) => {
    if (note.trim().length < 10) { toast.error("Write a note of at least 10 characters first. Every change is kept with its note."); return; }
    if (confirmText && !confirm(confirmText)) return;
    setBusy(true);
    try { const r = await run(); if (!r.ok) { toast.error(r.message); return; } toast.success(label); setNote(""); reload(); }
    catch { toast.error("The change could not be saved. Nothing was changed."); }
    finally { setBusy(false); }
  };
  const state = !d.control.autoEnabled ? "Off" : d.control.paused ? "Paused" : "Running";
  return <>
    <section className="pb-panel space-y-2 p-4"><Label htmlFor="bzf-note">Note for the record</Label>
      <Input id="bzf-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Why this is being changed (needed for every change on this page)" /></section>
    <Control d={d} state={state} note={note} busy={busy} act={act} reload={reload} />
    <Suppliers d={d} note={note} busy={busy} act={act} reload={reload} />
    <Money d={d} />
    <Exceptions d={d} note={note} busy={busy} act={act} />
    <Orders d={d} />
  </>;
}

type Act = (label: string, run: () => Promise<{ ok: true } | { ok: false; message: string }>, confirmText?: string) => Promise<void>;

function Control({ d, state, note, busy, act, reload }: { d: Live; state: string; note: string; busy: boolean; act: Act; reload: () => void }) {
  const save = useServerFn(setBazaarFulfillment), pause = useServerFn(pauseBazaarFulfillment);
  const saveMutation = useMutation({ mutationFn: save });
  const pauseMutation = useMutation({ mutationFn: pause });
  const pauseImmediately = () => pauseMutation.mutate({ data: { paused: true, note: "Owner emergency pause from the PB Bazaar dashboard" } }, {
    onSuccess: (r) => { if (!r.ok) toast.error(r.message); else { toast.success("Paused. No new supplier orders or payments will start."); reload(); } },
    onError: () => toast.error("The pause could not be confirmed. Please try again."),
  });
  const changing = busy || saveMutation.isPending || pauseMutation.isPending;
  const c = d.control;
  const [perOrder, setPerOrder] = useState(dollars(c.perOrderLimitCents));
  const [daily, setDaily] = useState(dollars(c.dailyLimitCents));
  const [increase, setIncrease] = useState(String(c.maxCostIncreaseBps / 100));
  const [increaseCap, setIncreaseCap] = useState(dollars(c.maxCostIncreaseCents));
  const [margin, setMargin] = useState(String(c.minProfitBps / 100));
  const [profit, setProfit] = useState(dollars(c.minProfitCents));
  useEffect(() => { setPerOrder(dollars(c.perOrderLimitCents)); setDaily(dollars(c.dailyLimitCents)); setIncrease(String(c.maxCostIncreaseBps / 100)); setProfit(dollars(c.minProfitCents)); setIncreaseCap(dollars(c.maxCostIncreaseCents)); setMargin(String(c.minProfitBps / 100)); }, [c.perOrderLimitCents, c.dailyLimitCents, c.maxCostIncreaseBps, c.minProfitCents, c.maxCostIncreaseCents, c.minProfitBps]);
  const settings = (on: boolean) => ({ on, perOrderLimitCents: toCents(perOrder), dailyLimitCents: toCents(daily), maxCostIncreaseBps: Math.round(Number(increase) * 100), minProfitCents: toCents(profit), maxCostIncreaseCents: toCents(increaseCap), minProfitBps: Math.round(Number(margin) * 100), note });
  const valid = [perOrder, daily, increase, increaseCap, profit, margin].every((v) => v.trim() !== "" && Number.isFinite(Number(v)) && Number(v) >= 0);
  const box = (id: string, label: string, value: string, set: (v: string) => void) => <div className="space-y-1"><Label htmlFor={id}>{label}</Label><Input id={id} inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} /></div>;
  return <section className="pb-panel space-y-4 p-4" data-testid="fulfillment-control">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Automatic buying</h2><span data-testid="fulfillment-state" className={`pb-chip ${state === "Running" ? "font-semibold text-foreground" : "text-muted-foreground"}`}>{state}</span></div>
    <div className="flex flex-wrap gap-2">
      {c.paused
        ? <Button variant="outline" disabled={busy} onClick={() => void act("Automatic buying resumed", () => pauseMutation.mutateAsync({ data: { paused: false, note } }))}>Resume</Button>
        : <Button variant="destructive" disabled={changing} onClick={pauseImmediately}>Emergency pause</Button>}
      {c.autoEnabled
        ? <Button variant="outline" disabled={changing || !valid} onClick={() => void act("Automatic buying is off", () => saveMutation.mutateAsync({ data: settings(false) }), "Switch automatic buying off? Paid orders go back to manual approval. Orders already paid to a supplier are still followed.")}>Switch off</Button>
        : <Button disabled={changing || !valid} onClick={() => void act("Automatic buying is on", () => saveMutation.mutateAsync({ data: settings(true) }), "Switch automatic buying on? From now on, paid real orders from switched-on suppliers are ordered, and paid for within the limits below, without anyone approving them first.")}>Switch on</Button>}
    </div>
    <p className="text-sm text-muted-foreground">The pause stops new orders and payments immediately and needs no note or staff code. Resuming, switching on and changing limits need your staff code.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      {box("bzf-per-order", "Most to pay a supplier for one order ($)", perOrder, setPerOrder)}
      {box("bzf-daily", "Most to pay suppliers in any 24 hours ($)", daily, setDaily)}
      {box("bzf-increase", "Allowed supplier price increase since checkout (%)", increase, setIncrease)}
      {box("bzf-increase-cap", "Maximum supplier price increase ($)", increaseCap, setIncreaseCap)}
      {box("bzf-profit", "Minimum net profit ($)", profit, setProfit)}
      {box("bzf-margin", "Minimum net profit margin (%)", margin, setMargin)}
    </div>
    <p className="text-sm text-muted-foreground">Both price-increase limits must pass. Net profit must meet both the dollar minimum and the percentage of goods and shipping revenue, excluding sales tax. Supplier goods and shipping, confirmed card fees and other recorded costs are deducted. Missing cost details or insufficient supplier funds stop automatic purchasing and create an exception.</p>
    <Button variant="outline" disabled={changing || !valid} onClick={() => void act("Limits saved", () => saveMutation.mutateAsync({ data: settings(c.autoEnabled) }))}>Save limits</Button>
    <p className="text-sm text-muted-foreground">Paid to suppliers in the last 24 hours: {formatCents(d.money.spent24hCents)} of {formatCents(c.dailyLimitCents)}.</p>
  </section>;
}

function Suppliers({ d, note, busy, act, reload }: { d: Live; note: string; busy: boolean; act: Act; reload: () => void }) {
  const set = useServerFn(setBazaarSupplierAutomation), check = useServerFn(checkBazaarSupplierCapability);
  const [checking, setChecking] = useState<string>();
  const runCheck = async (id: string) => {
    setChecking(id);
    try { const r = await check({ data: { supplierId: id } }); if (!r.ok) toast.error(r.message); else toast.success("Supplier checked"); reload(); }
    catch { toast.error("The supplier could not be checked."); }
    finally { setChecking(undefined); }
  };
  return <section className="pb-panel space-y-3 p-4" data-testid="fulfillment-suppliers"><h2 className="font-semibold">Suppliers</h2>
    <p className="text-sm text-muted-foreground">A supplier can be switched on only after a check from the last 7 days proved it can take our orders, and for paying, our payment. A check orders nothing and pays nothing.</p>
    {!d.suppliers.length ? <p className="text-sm text-muted-foreground">No connected supplier.</p> : <ul className="divide-y divide-border">{d.suppliers.map((s) => {
      const ok = s.check?.fresh === true;
      return <li key={s.id} className="space-y-2 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium">{s.name}</p>
          <span className="pb-chip text-xs">{s.autoOrder ? (s.autoPay ? "Buying and paying: on" : "Buying: on · paying: off") : "Manual"}</span></div>
        <p className="text-sm text-muted-foreground">{s.check ? <>{s.check.detail} {s.check.balanceCents !== null && <>Balance {formatCents(s.check.balanceCents)}. </>}Checked {when(s.check.checkedAt)}{s.check.fresh ? "." : " (too old to rely on; check again)."}</> : "Not checked yet."}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={checking === s.id} onClick={() => void runCheck(s.id)}>{checking === s.id ? "Checking…" : "Check supplier"}</Button>
          {!s.autoOrder && <Button size="sm" disabled={busy || !ok || !s.check?.canOrder} onClick={() => void act(`${s.name}: automatic buying on`, () => set({ data: { supplierId: s.id, autoOrder: true, autoPay: false, note } }))}>Switch on buying</Button>}
          {s.autoOrder && !s.autoPay && <Button size="sm" disabled={busy || !ok || !s.check?.canPay} onClick={() => void act(`${s.name}: automatic paying on`, () => set({ data: { supplierId: s.id, autoOrder: true, autoPay: true, note } }), `Let PullBid Live pay ${s.name} from the supplier balance without approval, within your limits?`)}>Switch on paying</Button>}
          {s.autoPay && <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(`${s.name}: automatic paying off`, () => set({ data: { supplierId: s.id, autoOrder: true, autoPay: false, note } }))}>Switch off paying</Button>}
          {s.autoOrder && <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(`${s.name}: back to manual`, () => set({ data: { supplierId: s.id, autoOrder: false, autoPay: false, note } }))}>Back to manual</Button>}
        </div>
      </li>;
    })}</ul>}
  </section>;
}

function Money({ d }: { d: Live }) {
  const m = d.money, margin = automaticMargin(m);
  const cell = (label: string, value: string, hint?: string) => <div className="pb-card space-y-1 p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-lg font-semibold">{value}</p>{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>;
  return <section className="space-y-3" data-testid="fulfillment-money"><h2 className="font-semibold">Money (real orders only)</h2>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {cell("Revenue", formatCents(m.revenueCents), `${m.paidOrders} paid orders · goods and shipping, before refunds`)}
      {cell("Refunded to customers", formatCents(m.refundedCents))}
      {cell("Paid to suppliers", formatCents(m.supplierPaidCents), m.supplierReservedCents > 0 ? `${formatCents(m.supplierReservedCents)} more in progress` : "by the automation")}
      {cell("Profit margin", margin ? `${margin.marginPct}%` : "—", margin ? `${formatCents(margin.profitCents)} on automatically bought orders, before card processing` : "No supplier has been paid automatically yet")}
    </div>
    <p className="text-sm text-muted-foreground">Sales tax collected ({formatCents(m.taxCents)}) is held for the authorities and is never counted as revenue or profit. Supplier orders you buy by hand are not in “Paid to suppliers”.</p>
    <div className="flex flex-wrap gap-2 text-sm">{Object.entries(d.stages).map(([k, n]) => <span key={k} className="pb-chip">{STAGE_LABEL[k] ?? k}: {n}</span>)}<span className="pb-chip">Waiting for manual approval: {d.waitingManual}</span></div>
  </section>;
}

function Exceptions({ d, note, busy, act }: { d: Live; note: string; busy: boolean; act: Act }) {
  const resolve = useServerFn(resolveBazaarException);
  return <section className="pb-panel space-y-3 p-4" data-testid="fulfillment-exceptions"><h2 className="font-semibold">Exceptions ({d.exceptions.length})</h2>
    {!d.exceptions.length ? <p className="text-sm text-muted-foreground">Nothing needs a person.</p> : <ul className="divide-y divide-border"><PagedRecords rows={d.exceptions} as="li" label="exceptions">{(page) => page.map((e) => <li key={e.id} className="space-y-2 py-3">
      <p className="font-medium">{e.orderNumber} <span className="text-sm font-normal text-muted-foreground">· {when(e.createdAt)}</span></p>
      <p className="text-sm">This order {EXCEPTION_NOTICE[e.code] ?? "needs a person to look at its fulfillment."}</p>
      <p className="text-sm text-muted-foreground">{e.detail}</p>
      <div className="flex flex-wrap gap-2">
        {e.canRetry && <Button size="sm" disabled={busy} onClick={() => void act("Resolved. The automation will try this order again.", () => resolve({ data: { exceptionId: e.id, retry: true, note } }))}>Resolved, try again</Button>}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void act("Resolved. The order stays with your team.", () => resolve({ data: { exceptionId: e.id, retry: false, note } }))}>Resolved, we handle it by hand</Button>
        <Button asChild size="sm" variant="ghost"><Link to="/admin/bazaar-orders">Open orders</Link></Button>
      </div>
    </li>)}</PagedRecords></ul>}
  </section>;
}

function Orders({ d }: { d: Live }) {
  return <section className="pb-panel space-y-3 p-4" data-testid="fulfillment-orders"><h2 className="font-semibold">Supplier orders (latest 50)</h2>
    {!d.orders.length ? <p className="text-sm text-muted-foreground">No order has been taken into automatic fulfillment yet.</p> : <ul className="divide-y divide-border"><PagedRecords rows={d.orders} as="li" label="orders">{(page) => page.map((o) => <li key={o.id} className="space-y-1 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium">{o.orderNumber} · {o.supplier}</p><span className="pb-chip text-xs">{o.heldReason ? STAGE_LABEL["held"] : STAGE_LABEL[o.stage] ?? o.stage}</span></div>
      <p className="text-sm text-muted-foreground">Customer paid {formatCents(o.revenueCents)} for goods and shipping · supplier cost at checkout {formatCents(o.quotedCostCents)} · supplier charge {o.chargeCents === null ? "—" : formatCents(o.chargeCents)}{o.trackingNumber ? ` · ${o.carrier ?? "Carrier"} ${o.trackingNumber}` : ""}</p>
      {o.lastError && <p className="text-sm text-muted-foreground">Last try ({o.attempts}): {o.lastError}</p>}
    </li>)}</PagedRecords></ul>}
  </section>;
}
