// The company-owned PullBid Founder Account, for the Owner only. Company savings (shares that were never earned) are shown apart
// from money owed to founders. Contribution history is grouped by the original founder and searched on the server.
import { Fragment, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createFounderReportFn, getFounderAccountFn, simulateFounderTransferFn } from "@/lib/founderProgram.functions";
import { FounderStatement } from "./FounderStatement";
import { DataTable, dateOnly, Empty, ExportButtons, GateMessage, money, Pager, REASON_LABEL, Section, Stat, StatusPill, TierPill, when } from "./founderUi";

const blank = { q: "", reason: "", status: "", tier: "", from: null as string | null, to: null as string | null, founderId: null as string | null, minCents: null as number | null, maxCents: null as number | null, page: 0 };
const select = "h-9 rounded-md border border-input bg-background px-2 text-sm";

export function FounderAccount() {
  const qc = useQueryClient();
  const load = useServerFn(getFounderAccountFn), simulate = useServerFn(simulateFounderTransferFn), report = useServerFn(createFounderReportFn);
  const [draft, setDraft] = useState(""), [f, setF] = useState(blank), [open, setOpen] = useState<string | null>(null), [amount, setAmount] = useState(""), [why, setWhy] = useState("");
  const q = useQuery({ queryKey: ["founder-account", f], queryFn: () => load({ data: f }), placeholderData: keepPreviousData, refetchInterval: 30_000 });
  const sim = useMutation({ mutationFn: () => simulate({ data: { amountCents: Math.round(Number(amount) * 100), reason: why, key: crypto.randomUUID() } }),
    onSuccess: (r) => { if (r.ok) { toast.success("Simulation recorded. Nothing was moved."); setAmount(""); setWhy(""); void qc.invalidateQueries({ queryKey: ["founder-account"] }); } else toast.error(r.message); }, onError: (e) => toast.error(e.message) });
  if (q.isError) return <GateMessage error={q.error} />;
  if (q.isLoading) return <p className="py-10 text-center text-sm text-muted-foreground">Loading the Founder Account…</p>;
  const d = q.data;
  if (!d) return <GateMessage error={new Error("Owner access required.")} />;
  if (!d.installed) return <Empty>The Founder Program records are not installed here yet.</Empty>;
  const p = d.position, n = (k: string) => Number(p[k] ?? 0), set = (patch: Partial<typeof blank>) => setF((x) => ({ ...x, ...patch, page: 0 }));
  const cents = Math.round(Number(amount) * 100);
  return (
    <div className="space-y-4" data-testid="founder-account">
      <Section title="Position" about={`As of ${when(d.asOf)}. Refreshes every 30 seconds.`}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Company savings held" value={money(n("reconciled_cents"))} note="Reconciled, company-owned" tone="good" />
          <Stat label="Provisional" value={money(n("provisional_cents"))} note="Ledger only until the hold ends" />
          <Stat label="Free above the floor" value={money(n("free_cents"))} note={`Emergency floor ${money(n("floor_cents"))}`} />
          <Stat label="Transferred to operating" value={money(n("transferred_cents"))} />
          <Stat label="Lifetime contributed" value={money(n("lifetime_gross_cents"))} note="Never resets on a transfer" />
          <Stat label="Lifetime reversed" value={money(n("lifetime_reversed_cents"))} note={`Net ${money(n("lifetime_net_cents"))}`} />
          <Stat label="Owed to founders" value={money(n("founder_liabilities_cents"))} note="A separate liability, never transferable" tone="warn" />
          <Stat label="Provider-confirmed funding" value={money(n("provider_funded_cents"))} note={n("unfunded_cents") > 0 ? `${money(n("unfunded_cents"))} is ledger only` : "Fully funded"} tone={n("unfunded_cents") > 0 ? "warn" : "good"} />
        </div>
        {n("deficit_cents") > 0 ? <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm font-semibold">Deficit of {money(n("deficit_cents"))}: a sale was refunded after its savings were transferred. No transfer is possible until it is resolved.</p> : null}
        {n("founders_owe_cents") > 0 ? <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">Founders owe back {money(n("founders_owe_cents"))} after refunds on amounts already paid. It is recovered from their future earnings.</p> : null}
        <p className="text-xs text-muted-foreground">No bank account or deposit is shown here because none exists yet: these are ledger amounts until a funding plan is approved and a provider confirms the money.</p>
      </Section>

      <FounderStatement />

      <Section title="Withdrawal history and transfers to the operating account" about="Only reconciled, company-owned savings above the emergency floor can move, oldest contribution first, each cent tied to its source. In this build a transfer is a simulation: it records the plan and moves nothing.">
        <div className="grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)_auto]">
          <Input inputMode="decimal" placeholder="Amount in dollars" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount to transfer" />
          <Input placeholder="Reason (required)" value={why} onChange={(e) => setWhy(e.target.value)} maxLength={500} aria-label="Reason for the transfer" />
          <Button disabled={sim.isPending || !(cents > 0) || why.trim().length < 5} onClick={() => sim.mutate()}>Simulate transfer</Button>
        </div>
        <DataTable label="Transfers" empty="No withdrawals, transfers or simulations yet." head={["Date", "Amount", "Status", "Reason", "Provider reference", "Sources"]}
          rows={d.transfers.map((t) => [when(t.at), money(t.amountCents), t.status === "simulated" ? "Simulated (nothing moved)" : "Confirmed", t.reason, t.providerRef ?? "—", `${t.sources.length} contribution${t.sources.length === 1 ? "" : "s"}`])} />
      </Section>

      <Section title="Contribution history" about="Grouped by the founder whose unearned share it was. Open a founder to see each seller, buyer and sale."
        actions={<div className="flex flex-wrap gap-3"><div><p className="mb-1 text-xs font-semibold text-muted-foreground">Full account</p><ExportButtons label="Download the full account report" make={(format) => report({ data: { kind: "full_account", format, founderId: null, filter: blank } })} /></div>
          {d.filtered ? <div><p className="mb-1 text-xs font-semibold text-muted-foreground">This search</p><ExportButtons label="Download this search" make={(format) => report({ data: { kind: "filtered_search", format, founderId: null, filter: { ...f, page: 0 } } })} /></div> : null}</div>}>
        <form className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_auto]" role="search" onSubmit={(e) => { e.preventDefault(); set({ q: draft }); }}>
          <div className="relative"><Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden /><Input className="pl-8" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={120} placeholder="Search name, username, founder number or ID, seller, buyer, order, show, payment reference, date, amount…" aria-label="Search contribution history" /></div>
          <div className="flex gap-2"><Button type="submit">Search</Button><Button type="button" variant="outline" onClick={() => { setDraft(""); setF(blank); }}>Clear</Button></div>
        </form>
        <div className="flex flex-wrap items-end gap-2 text-sm">
          <label className="grid gap-1"><span className="text-xs text-muted-foreground">Reason</span><select className={select} value={f.reason} onChange={(e) => set({ reason: e.target.value })}><option value="">All reasons</option>{Object.entries(REASON_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="grid gap-1"><span className="text-xs text-muted-foreground">Founder status</span><select className={select} value={f.status} onChange={(e) => set({ status: e.target.value })}><option value="">Any status</option>{["active", "grace", "suspended", "final_warning", "terminated", "fraud_hold"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</select></label>
          <label className="grid gap-1"><span className="text-xs text-muted-foreground">Tier</span><select className={select} value={f.tier} onChange={(e) => set({ tier: e.target.value })}><option value="">Any tier</option><option value="diamond">Diamond</option><option value="gold">Gold</option><option value="silver">Silver</option></select></label>
          <label className="grid gap-1"><span className="text-xs text-muted-foreground">From</span><Input type="date" className="h-9 w-40" value={f.from ?? ""} onChange={(e) => set({ from: e.target.value || null })} /></label>
          <label className="grid gap-1"><span className="text-xs text-muted-foreground">To</span><Input type="date" className="h-9 w-40" value={f.to ?? ""} onChange={(e) => set({ to: e.target.value || null })} /></label>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-live="polite">
          <Stat label={d.filtered ? "Matching contributions" : "All contributions"} value={d.subtotal.count.toLocaleString()} note={d.filtered ? `of ${d.account.count.toLocaleString()} in the account` : undefined} />
          <Stat label={d.filtered ? "Subtotal of this search (net)" : "Total (net)"} value={money(d.subtotal.netCents)} note={d.filtered ? `Account total ${money(d.account.netCents)}` : undefined} />
          <Stat label="Still held" value={money(d.subtotal.heldCents + d.subtotal.provisionalCents)} note={`${money(d.subtotal.provisionalCents)} provisional`} />
          <Stat label="Already transferred" value={money(d.subtotal.transferredCents)} />
        </div>
        {!d.complete ? <p className="text-xs text-amber-600 dark:text-amber-300">Showing the most recent 20,000 contributions only.</p> : null}
        {d.groups.length === 0 ? <Empty>{d.filtered ? "Nothing matches this search." : "No contributions yet. This account fills only when a share was not earned: a founder who is not eligible, an expired referral, or an amount over the monthly limit."}</Empty> : (
          <div className="max-w-full overflow-x-auto rounded-lg border border-border" role="region" aria-label="Contributions by founder" tabIndex={0}>
            <table className="w-full min-w-max text-left text-sm">
              <thead className="bg-muted/60 text-xs text-muted-foreground"><tr>{["", "Founder", "Status", "Not eligible since", "Reason", "Sales", "Lifetime contributed", "Reversed", "After cutoff", "Still held", "Transferred"].map((h, i) => <th key={i} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold">{h}</th>)}</tr></thead>
              <tbody>{d.groups.map((g) => {
                const isOpen = open === g.founderId, rows = d.rows.filter((r) => r.founderId === g.founderId);
                return (<Fragment key={g.founderId}>
                  <tr className="border-t border-border">
                    <td className="px-2 py-2"><button type="button" className="rounded p-1 hover:bg-muted focus-visible:outline-2" aria-expanded={isOpen} aria-label={`${isOpen ? "Hide" : "Show"} sales for founder ${g.founderNumber}`} onClick={() => setOpen(isOpen ? null : g.founderId)}>{isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</button></td>
                    <td className="whitespace-nowrap px-3 py-2"><span className="font-bold">{g.name ?? (g.username ? `@${g.username}` : "Founder")}</span> <span className="text-muted-foreground">{g.username && g.name ? `@${g.username} · ` : ""}</span><TierPill tier={g.tier} number={g.founderNumber} /></td>
                    <td className="px-3 py-2"><StatusPill status={g.status} /></td>
                    <td className="whitespace-nowrap px-3 py-2">{when(g.inactiveSince)}</td>
                    <td className="whitespace-nowrap px-3 py-2">{g.reasons.map((r) => REASON_LABEL[r] ?? r).join(", ")}</td>
                    <td className="px-3 py-2 tabular-nums">{g.count}</td><td className="px-3 py-2 font-bold tabular-nums">{money(g.grossCents)}</td><td className="px-3 py-2 tabular-nums">{money(g.reversedCents)}</td>
                    <td className="px-3 py-2 tabular-nums">{money(g.afterCutoffCents)}</td><td className="px-3 py-2 tabular-nums">{money(g.heldCents + g.provisionalCents)}</td><td className="px-3 py-2 tabular-nums">{money(g.transferredCents)}</td>
                  </tr>
                  {isOpen ? <tr className="border-t border-border bg-muted/30"><td colSpan={11} className="p-3">
                    <p className="mb-2 text-xs text-muted-foreground">Sellers: {g.sellers.filter(Boolean).map((s) => `@${s}`).join(", ") || "none"} · Buyers: {g.buyers.filter(Boolean).map((s) => `@${s}`).join(", ") || "none"}{rows.length < g.count ? ` · showing ${rows.length} of ${g.count} on this page` : ""}</p>
                    <DataTable label={`Sales for founder ${g.founderNumber}`} empty="These sales are on another page of the list below." head={["Sale paid", "Order", "Show", "Seller", "Buyer", "Side", "Reason", "Commission", "Contributed", "Reversed", "Held", "Transferred", "After cutoff", "Payment reference"]}
                      rows={rows.map((r) => [when(r.paidAt), r.orderNumber ?? r.orderId.slice(0, 8), r.streamId ? r.streamId.slice(0, 8) : "Marketplace", r.seller ? `@${r.seller}` : "—", r.buyer ? `@${r.buyer}` : "—", r.side, REASON_LABEL[r.reason] ?? r.reason, money(r.commissionCents), money(r.grossCents), money(r.reversedCents), money(r.heldCents + r.provisionalCents), money(r.transferredCents), r.afterCutoff ? "Yes" : "No", r.paymentRef ?? "—"])} />
                  </td></tr> : null}
                </Fragment>);
              })}</tbody>
            </table>
          </div>
        )}
        <h3 className="pt-2 text-sm font-black">Every contribution</h3>
        <DataTable label="Every contribution" empty="No contributions." head={["Sale paid", "Founder", "Reason", "Side", "Seller", "Buyer", "Order", "Net", "Held", "Transferred"]}
          rows={d.rows.map((r) => [dateOnly(r.paidAt), `#${r.founderNumber} ${r.founderName ?? r.founderUsername ?? ""}`, REASON_LABEL[r.reason] ?? r.reason, r.side, r.seller ? `@${r.seller}` : "—", r.buyer ? `@${r.buyer}` : "—", r.orderNumber ?? r.orderId.slice(0, 8), money(r.netCents), money(r.heldCents + r.provisionalCents), money(r.transferredCents)])} />
        <Pager page={d.page} pages={d.pages} onPage={(page) => setF((x) => ({ ...x, page }))} />
      </Section>
    </div>
  );
}
