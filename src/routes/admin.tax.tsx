import { createFileRoute, Link } from "@tanstack/react-router";
import { MgmtSection } from '@/components/admin/ManagementKit';
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FinancialAdminGate } from "@/components/admin/FinancialAdminGate";
import { TaxRegisterPanel } from "@/components/admin/TaxRegisterPanel";
import { TaxPaymentsPanel } from "@/components/admin/TaxPaymentsPanel";
import { getLiveTestReadiness, getOwnerTaxCenter, getOwnerTaxOverview } from "@/lib/taxForms.functions";
import { TAX_CENTER_DIVISION_LABEL } from "@/lib/tax/taxCenter";

export const Route = createFileRoute("/admin/tax")({
  head: () => ({ meta: [{ title: "Tax Center — Owner" }, { name: "robots", content: "noindex" }] }),
  component: () => <FinancialAdminGate><Page /></FinancialAdminGate>,
});

const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const OPEN_ITEMS = [
  "Accountant: states where PullBid Live must collect as a marketplace facilitator, and from what date",
  "Stripe: a tax registration for each of those states in the real account — until then, payments shipped there are stopped",
  "Accountant: product tax code for each department (every item is sent as general physical goods today, so product exemptions are not applied)",
  "Filing with the states: not set up here; you pay each state yourself and record the payment under Tax payments to states",
  "Accountant: state 1099-K thresholds and the federal threshold year",
  "Stripe: decision on Stripe's 1099 tax-form product for seller tax IDs and filing",
];

function Page() {
  const [year, setYear] = useState(() => new Date().getUTCFullYear());
  const load = useServerFn(getOwnerTaxOverview);
  const q = useQuery({ queryKey: ["owner-tax", year], retry: false, queryFn: () => load({ data: { year } }) });
  const d = q.data;
  const loadReady = useServerFn(getLiveTestReadiness);
  const ready = useQuery({ queryKey: ["owner-live-test-readiness"], retry: false, queryFn: () => loadReady() }).data;
  const loadCenter = useServerFn(getOwnerTaxCenter);
  const center = useQuery({ queryKey: ["owner-tax-center", year], retry: false, queryFn: () => loadCenter({ data: { year } }) });
  const c = center.data;
  function downloadTax() {
    if (!c) return;
    const url = URL.createObjectURL(new Blob([c.csv], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `sales-tax-by-jurisdiction-${c.year}.csv`; a.click(); URL.revokeObjectURL(url);
  }
  function download() {
    if (!d) return;
    const url = URL.createObjectURL(new Blob([d.csv], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `1099-k-worksheet-${d.year}.csv`; a.click(); URL.revokeObjectURL(url);
  }
  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-6">
        <div className="pb-hero grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 p-4 sm:p-5">
          <div className="min-w-0"><h1 className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">Tax Center</h1><p className="text-sm text-muted-foreground">Sales tax is held for tax authorities. It is never PullBid Live revenue, seller earnings or available company funds.</p></div>
          <label className="text-sm">Year <select aria-label="Year" className="ml-2 h-9 rounded-md border border-input bg-background px-2" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {[0, 1, 2].map((n) => { const y = new Date().getUTCFullYear() - n; return <option key={y} value={y}>{y}</option>; })}</select></label>
        </div>
        {q.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
        {q.isError && <p role="alert" className="text-sm text-destructive">This screen is for the owner only, or the figures could not be read.</p>}
        {center.isError && <p role="alert" className="text-sm text-destructive">The Tax Center figures could not be read.</p>}
        {c && <>
          <Card className="p-4" data-testid="tax-center-totals">
            <h2 className="font-semibold">Sales tax, {c.year} — real payments</h2>
            {c.unread.length > 0 && <p role="alert" className="mt-2 rounded-md bg-destructive/10 px-2 py-1.5 text-sm text-destructive">Could not be read, so the totals below leave it out: {c.unread.join("; ")}.</p>}
            {c.truncated && <p className="mt-2 text-sm text-amber-600">Only the first 20,000 sales of a division were read.</p>}
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div><dt className="text-muted-foreground">Total collected</dt><dd className="text-lg font-semibold tabular-nums">{money(c.real.collectedCents)}</dd></div>
              <div><dt className="text-muted-foreground">Refunded to buyers</dt><dd className="text-lg font-semibold tabular-nums">{money(c.real.refundedCents)}</dd></div>
              <div><dt className="text-muted-foreground">Tax held from this year</dt><dd className="text-lg font-semibold tabular-nums">{money(c.real.heldCents)}</dd></div>
              <div><dt className="text-muted-foreground">Paid to states (all years)</dt><dd className="text-lg font-semibold tabular-nums">{c.payments.read ? money(c.payments.remittedCents) : "—"}</dd></div>
              <div><dt className="text-muted-foreground">Taxed sales</dt><dd className="text-lg font-semibold tabular-nums">{money(c.real.taxedSalesCents)}</dd></div>
              <div><dt className="text-muted-foreground">Sales with no tax</dt><dd className="text-lg font-semibold tabular-nums">{money(c.real.untaxedSalesCents)}</dd></div>
              <div><dt className="text-muted-foreground">Paid sales</dt><dd className="text-lg font-semibold tabular-nums">{c.real.sales}</dd></div>
              <div><dt className="text-muted-foreground">Paid sales with no tax</dt><dd className="text-lg font-semibold tabular-nums">{c.untaxedRealSales}</dd></div>
            </dl>
            <p className="mt-3 text-sm text-muted-foreground">Tax held is everything collected minus what was returned to buyers with refunds. PB Bazaar keeps one amount per refund, so its refunded tax is the same share of the tax as the refund is of the payment; a full refund returns all of it. Payments to states are recorded for all years together in the next section.</p>
            {c.test.sales > 0 && <p className="mt-2 text-sm text-muted-foreground">Test mode (not real money, not a liability): {c.test.sales} sales, {money(c.test.collectedCents)} test tax.</p>}
            <Button className="mt-4" variant="outline" onClick={downloadTax}>Download tax report (CSV)</Button>
          </Card>
          <TaxPaymentsPanel payments={c.payments} complete={c.unread.length === 0 && !c.truncated} />
          <MgmtSection id="tax-by-division" title={<>By division</>}><div>
            {c.divisions.length === 0 ? <p className="mt-2 text-sm">No paid sales this year.</p> :
              <div className="mt-3 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-3">Division</th><th className="py-1 pr-3 text-right">Sales</th><th className="py-1 pr-3 text-right">Taxed sales</th><th className="py-1 pr-3 text-right">No-tax sales</th><th className="py-1 pr-3 text-right">Collected</th><th className="py-1 pr-3 text-right">Refunded</th><th className="py-1 text-right">Held</th></tr></thead>
                <tbody>{c.divisions.map((d) => <tr key={`${d.division}-${d.test}`} className="border-t border-border"><td className="py-1 pr-3">{TAX_CENTER_DIVISION_LABEL[d.division]}{d.test && <span className="ml-1 rounded bg-muted px-1 text-[10px]">test mode</span>}</td><td className="py-1 pr-3 text-right tabular-nums">{d.sales}</td><td className="py-1 pr-3 text-right tabular-nums">{money(d.taxedSalesCents)}</td><td className="py-1 pr-3 text-right tabular-nums">{money(d.untaxedSalesCents)}</td><td className="py-1 pr-3 text-right tabular-nums">{money(d.collectedCents)}</td><td className="py-1 pr-3 text-right tabular-nums">{money(d.refundedCents)}</td><td className="py-1 text-right tabular-nums">{money(d.heldCents)}</td></tr>)}</tbody></table></div>}
          </div></MgmtSection>
          <MgmtSection id="tax-by-state-and-jurisdiction" title={<>By state and jurisdiction</>}><div data-testid="tax-center-jurisdictions">
            <p className="mt-1 text-sm text-muted-foreground">The jurisdictions are the state, county, city and special districts the tax service named for the delivery address (or the pickup place).</p>
            {c.rows.length === 0 ? <p className="mt-2 text-sm">No paid sales this year.</p> :
              <div className="mt-3 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-3">State</th><th className="py-1 pr-3">Jurisdictions</th><th className="py-1 pr-3">Division</th><th className="py-1 pr-3">Worked out by</th><th className="py-1 pr-3 text-right">Sales</th><th className="py-1 pr-3 text-right">Collected</th><th className="py-1 pr-3 text-right">Refunded</th><th className="py-1 text-right">Held</th></tr></thead>
                <tbody>{c.rows.map((r) => <tr key={[r.division, r.test, r.state, r.jurisdiction, r.source].join("|")} className="border-t border-border align-top"><td className="py-1 pr-3">{r.state}</td><td className="py-1 pr-3">{r.jurisdiction}</td><td className="py-1 pr-3">{TAX_CENTER_DIVISION_LABEL[r.division]}{r.test && <span className="ml-1 rounded bg-muted px-1 text-[10px]">test mode</span>}</td><td className="py-1 pr-3">{r.source}</td><td className="py-1 pr-3 text-right tabular-nums">{r.sales}</td><td className="py-1 pr-3 text-right tabular-nums">{money(r.collectedCents)}</td><td className="py-1 pr-3 text-right tabular-nums">{money(r.refundedCents)}</td><td className="py-1 text-right tabular-nums">{money(r.heldCents)}</td></tr>)}</tbody></table></div>}
          </div></MgmtSection>
          <TaxRegisterPanel />
          <MgmtSection id="tax-registrations-and-filing-deadlines" title={<>Registrations and filing deadlines</>}><div data-testid="tax-center-registrations">
            {!ready ? <p className="mt-2 text-sm text-muted-foreground">Loading…</p> : !ready.live.ok ? <p className="mt-2 text-sm">Stripe's list of tax registrations for the real account could not be read from here.</p> : ready.live.states.length === 0 ? <p className="mt-2 text-sm">No state is registered for tax collection in the real Stripe account. Until a state is registered there, every payment shipped to it is stopped before any charge.</p> :
              <ul className="mt-2 flex flex-wrap gap-2 text-sm">{ready.live.states.map((x) => <li key={x.state} className="rounded-md border border-border px-2 py-1">{x.state} — {x.status}</li>)}</ul>}
            <p className="mt-3 text-sm text-muted-foreground">Each state assigns a filing schedule when PullBid Live registers there; record it and the next due date on that state's line in the register above. Nothing on this page files a return or pays a state.</p>
          </div></MgmtSection>
        </>}
        {ready && <MgmtSection id="tax-controlled-real-money-testing" title={<>Controlled real-money testing</>}><div data-testid="live-test-readiness">
          <p className="mt-1 text-sm text-muted-foreground">Read-only. Real payments between named test accounts only; public seller sales are a separate switch.</p>
          <ul className="mt-3 space-y-1 text-sm">
            <li>Real seller sales for everyone: <strong>{ready.publicSalesOpen ? "open" : "closed"}</strong></li>
            <li>Controlled testing: <strong>{ready.controlledActive ? "switched on" : ready.controlledApproved ? "approved, but fewer than two test accounts are listed" : "not approved (no real charge possible)"}</strong></li>
            <li>Test accounts listed: <strong>{ready.testAccounts}</strong> (<Link to="/admin/test-accounts" className="underline">manage</Link>) — largest single test payment <strong>{money(ready.capCents)}</strong></li>
            <li>Stripe tax, real account: <strong>{!ready.live.ok ? "could not be read" : ready.liveCollectingStates.length ? `collecting in ${ready.liveCollectingStates.join(", ")}` : "no state registered — every taxable test payment will be stopped"}</strong></li>
            <li>Stripe tax, test account: <strong>{!ready.test.ok ? "could not be read" : ready.test.states.filter((x) => x.status === "active").map((x) => x.state).join(", ") || "no state registered"}</strong></li>
            {ready.live.ok && <li>Real account default product tax code: <strong>{ready.live.defaultTaxCode ?? "none"}</strong> — test payments send the physical-goods code {ready.testTaxCode} instead</li>}
          </ul>
        </div></MgmtSection>}
        {d && <>
          <MgmtSection id="tax-status" title={<>Status</>}><div>
            <ul className="mt-2 space-y-1 text-sm">
              <li>Sales tax at checkout: <strong>worked out by Stripe Tax for the delivery address on every shipped purchase, and for the pickup place on Local Pickup</strong></li>
              <li>Seller tax form records: <strong>{d.storageReady ? "set up" : "not set up"}</strong> — {d.forms.onFile} on file</li>
            </ul>
          </div></MgmtSection>
          <MgmtSection id="tax-sales-tax-held" title={<>Sales tax held, {d.year}</>}><div>
            <p className="mt-1 text-sm text-muted-foreground">Total held {money(d.taxHeld.totalHeldCents)} — of which {money(d.taxHeld.estimatedCents)} was collected under the earlier flat state estimate.{d.truncated ? " Only the first 20,000 orders were read." : ""}</p>
            {d.taxHeld.states.length === 0 ? <p className="mt-3 text-sm">No tax was collected on paid orders this year.</p> :
              <div className="mt-3 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-3">Ship-to state</th><th className="py-1 pr-3">Worked out by</th><th className="py-1 pr-3 text-right">Orders</th><th className="py-1 pr-3 text-right">Collected</th><th className="py-1 pr-3 text-right">Refunded</th><th className="py-1 text-right">Held</th></tr></thead>
                <tbody>{d.taxHeld.states.map((s) => <tr key={`${s.state}-${s.provider}`} className="border-t border-border"><td className="py-1 pr-3">{s.state}</td><td className="py-1 pr-3">{s.provider === "stripe_tax" ? "Stripe Tax" : "Earlier flat estimate"}</td><td className="py-1 pr-3 text-right">{s.orders}</td><td className="py-1 pr-3 text-right">{money(s.collectedCents)}</td><td className="py-1 pr-3 text-right">{money(s.refundedCents)}</td><td className="py-1 text-right font-medium">{money(s.heldCents)}</td></tr>)}</tbody></table></div>}
          </div></MgmtSection>
          <MgmtSection id="tax-1099-k-worksheet" title={<>1099-K worksheet, {d.year}</>}><div>
            <p className="mt-1 text-sm text-muted-foreground">Gross payments per seller before fees and refunds. A worksheet for your accountant, not a filing. Federal line used: over $20,000 and over 200 payments; state lines are not set until the accountant confirms them.</p>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div><dt className="text-muted-foreground">Sellers paid</dt><dd className="text-lg font-semibold">{d.forms.sellers}</dd></div>
              <div><dt className="text-muted-foreground">Gross payments</dt><dd className="text-lg font-semibold">{money(d.forms.grossCents)}</dd></div>
              <div><dt className="text-muted-foreground">Over the federal line</dt><dd className="text-lg font-semibold">{d.forms.federalForms}</dd></div>
              <div><dt className="text-muted-foreground">Of those, no tax form</dt><dd className="text-lg font-semibold">{d.forms.missingIdentity}</dd></div>
            </dl>
            <Button className="mt-4" variant="outline" onClick={download}>Download worksheet (CSV)</Button>
          </div></MgmtSection>
          <MgmtSection id="tax-still-needed-from-the-accountant-and-in-stripe" title={<>Still needed from the accountant and in Stripe</>}><div>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{OPEN_ITEMS.map((x) => <li key={x}>{x}</li>)}</ul>
          </div></MgmtSection>
        </>}
      </div>
    </AppShell>
  );
}
