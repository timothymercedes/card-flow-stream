import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FinancialAdminGate } from "@/components/admin/FinancialAdminGate";
import { getLiveTestReadiness, getOwnerTaxOverview } from "@/lib/taxForms.functions";

export const Route = createFileRoute("/admin/tax")({
  head: () => ({ meta: [{ title: "Tax — Owner" }, { name: "robots", content: "noindex" }] }),
  component: () => <FinancialAdminGate><Page /></FinancialAdminGate>,
});

const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const OPEN_ITEMS = [
  "Accountant: states where PullBid Live must collect, and from what date",
  "Accountant: whether shipping is taxable in each of those states",
  "Accountant: product tax code for each Marketplace department",
  "Accountant: state 1099-K thresholds and the federal threshold year",
  "Accountant: record retention, and treatment of tax collected under the flat estimate",
  "Stripe: tax registrations for the confirmed states (Test Mode first)",
  "Stripe: decision on Stripe's 1099 tax-form product for seller tax IDs and filing",
];

function Page() {
  const [year, setYear] = useState(() => new Date().getUTCFullYear());
  const load = useServerFn(getOwnerTaxOverview);
  const q = useQuery({ queryKey: ["owner-tax", year], retry: false, queryFn: () => load({ data: { year } }) });
  const d = q.data;
  const loadReady = useServerFn(getLiveTestReadiness);
  const ready = useQuery({ queryKey: ["owner-live-test-readiness"], retry: false, queryFn: () => loadReady() }).data;
  function download() {
    if (!d) return;
    const url = URL.createObjectURL(new Blob([d.csv], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `1099-k-worksheet-${d.year}.csv`; a.click(); URL.revokeObjectURL(url);
  }
  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-6">
        <div className="pb-hero grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 p-4 sm:p-5">
          <div className="min-w-0"><h1 className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">Tax</h1><p className="text-sm text-muted-foreground">Read-only. Tax is held for tax authorities and is never earnings.</p></div>
          <label className="text-sm">Year <select aria-label="Year" className="ml-2 h-9 rounded-md border border-input bg-background px-2" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {[0, 1, 2].map((n) => { const y = new Date().getUTCFullYear() - n; return <option key={y} value={y}>{y}</option>; })}</select></label>
        </div>
        {q.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
        {q.isError && <p role="alert" className="text-sm text-destructive">This screen is for the owner only, or the figures could not be read.</p>}
        {ready && <Card className="p-4" data-testid="live-test-readiness">
          <h2 className="font-semibold">Controlled real-money testing</h2>
          <p className="mt-1 text-sm text-muted-foreground">Read-only. Real payments between named test accounts only; public seller sales are a separate switch.</p>
          <ul className="mt-3 space-y-1 text-sm">
            <li>Real seller sales for everyone: <strong>{ready.publicSalesOpen ? "open" : "closed"}</strong></li>
            <li>Controlled testing: <strong>{ready.controlledActive ? "switched on" : ready.controlledApproved ? "approved, but fewer than two test accounts are listed" : "not approved (no real charge possible)"}</strong></li>
            <li>Test accounts listed: <strong>{ready.testAccounts}</strong> (<Link to="/admin/test-accounts" className="underline">manage</Link>) — largest single test payment <strong>{money(ready.capCents)}</strong></li>
            <li>Stripe tax, real account: <strong>{!ready.live.ok ? "could not be read" : ready.liveCollectingStates.length ? `collecting in ${ready.liveCollectingStates.join(", ")}` : "no state registered — every taxable test payment will be stopped"}</strong></li>
            <li>Stripe tax, test account: <strong>{!ready.test.ok ? "could not be read" : ready.test.states.filter((x) => x.status === "active").map((x) => x.state).join(", ") || "no state registered"}</strong></li>
            {ready.live.ok && <li>Real account default product tax code: <strong>{ready.live.defaultTaxCode ?? "none"}</strong> — test payments send the physical-goods code {ready.testTaxCode} instead</li>}
          </ul>
        </Card>}
        {d && <>
          <Card className="p-4">
            <h2 className="font-semibold">Status</h2>
            <ul className="mt-2 space-y-1 text-sm">
              <li>Destination-based tax at checkout: <strong>{d.released ? "released for Test Mode" : "not released (flat state estimate in use)"}</strong></li>
              <li>Seller tax form records: <strong>{d.storageReady ? "set up" : "not set up"}</strong> — {d.forms.onFile} on file</li>
            </ul>
          </Card>
          <Card className="p-4">
            <h2 className="font-semibold">Sales tax held, {d.year}</h2>
            <p className="mt-1 text-sm text-muted-foreground">Total held {money(d.taxHeld.totalHeldCents)} — of which {money(d.taxHeld.estimatedCents)} was collected under the flat state estimate.{d.truncated ? " Only the first 20,000 orders were read." : ""}</p>
            {d.taxHeld.states.length === 0 ? <p className="mt-3 text-sm">No tax was collected on paid orders this year.</p> :
              <div className="mt-3 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-3">Ship-to state</th><th className="py-1 pr-3">Worked out by</th><th className="py-1 pr-3 text-right">Orders</th><th className="py-1 pr-3 text-right">Collected</th><th className="py-1 pr-3 text-right">Refunded</th><th className="py-1 text-right">Held</th></tr></thead>
                <tbody>{d.taxHeld.states.map((s) => <tr key={`${s.state}-${s.provider}`} className="border-t border-border"><td className="py-1 pr-3">{s.state}</td><td className="py-1 pr-3">{s.provider === "stripe_tax" ? "Stripe Tax" : "Flat estimate"}</td><td className="py-1 pr-3 text-right">{s.orders}</td><td className="py-1 pr-3 text-right">{money(s.collectedCents)}</td><td className="py-1 pr-3 text-right">{money(s.refundedCents)}</td><td className="py-1 text-right font-medium">{money(s.heldCents)}</td></tr>)}</tbody></table></div>}
          </Card>
          <Card className="p-4">
            <h2 className="font-semibold">1099-K worksheet, {d.year}</h2>
            <p className="mt-1 text-sm text-muted-foreground">Gross payments per seller before fees and refunds. A worksheet for your accountant, not a filing. Federal line used: over $20,000 and over 200 payments; state lines are not set until the accountant confirms them.</p>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div><dt className="text-muted-foreground">Sellers paid</dt><dd className="text-lg font-semibold">{d.forms.sellers}</dd></div>
              <div><dt className="text-muted-foreground">Gross payments</dt><dd className="text-lg font-semibold">{money(d.forms.grossCents)}</dd></div>
              <div><dt className="text-muted-foreground">Over the federal line</dt><dd className="text-lg font-semibold">{d.forms.federalForms}</dd></div>
              <div><dt className="text-muted-foreground">Of those, no tax form</dt><dd className="text-lg font-semibold">{d.forms.missingIdentity}</dd></div>
            </dl>
            <Button className="mt-4" variant="outline" onClick={download}>Download worksheet (CSV)</Button>
          </Card>
          <Card className="p-4">
            <h2 className="font-semibold">Still needed before tax can be switched on</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{OPEN_ITEMS.map((x) => <li key={x}>{x}</li>)}</ul>
          </Card>
        </>}
      </div>
    </AppShell>
  );
}
