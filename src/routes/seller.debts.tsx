import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { BadgeDollarSign, CheckCircle2, Lock, Receipt } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { EmptyPanel, MetricCard, PageTitle, Panel } from "@/components/PageKit";
import { ProgrammeNotice, SimpleTable, shortId, useServerLoad, when } from "@/components/pickup/PickupKit";
import { useAuth } from "@/hooks/useAuth";
import { getSellerDebtFn } from "@/lib/pickupCenter.functions";
import { DEBT_LABELS, money } from "@/lib/pickupCenter";

export const Route = createFileRoute("/seller/debts")({
  component: SellerDebts,
  head: () => ({ meta: [
    { title: "Amounts owed to PullBid Live — Seller Hub" }, { name: "description", content: "Fees and penalties you owe PullBid Live and how they are recovered from future earnings." },
    { property: "og:title", content: "Amounts owed to PullBid Live" }, { property: "og:description", content: "Seller fees owed and their recovery history." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
});

function SellerDebts() {
  const { user, loading } = useAuth();
  const read = useServerFn(getSellerDebtFn);
  const { data: d, failed } = useServerLoad(() => read(), !!user);
  const known = !!d?.state.installed;
  const v = (cents: number | undefined) => (known ? money(cents) : null);
  return (
    <AppShell>
      <section className="mx-auto max-w-5xl space-y-5 px-4 py-6">
        <Link to="/payouts" className="text-sm text-primary">Sales &amp; Wallet</Link>
        <PageTitle icon={Receipt} tone="gold" title="Amounts owed to PullBid Live" subtitle="Recovered automatically from your future earnings, oldest first. PullBid Live never takes money from your bank account or card." />
        {!user ? <EmptyPanel icon={Receipt} title={loading ? "Loading…" : "Sign in to see this page"} actions={loading ? undefined : <Link to="/auth" search={{ returnTo: "/seller/debts" }} className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground">Sign In</Link>} />
          : !d ? <EmptyPanel compact role="status" tone={failed ? "error" : "primary"} title={failed ? "Couldn't load this page" : "Loading…"} /> : (
          <>
            <ProgrammeNotice state={d.state} />
            {d.withdrawalsLocked && <p role="alert" className="pb-panel flex items-center gap-2 p-3 text-sm font-semibold"><Lock className="h-4 w-4 text-destructive" />Withdrawals are paused until {money(d.owedCents)} is recovered from your earnings.</p>}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <MetricCard icon={BadgeDollarSign} tone="gold" label="Still owed" value={v(d.owedCents)} />
              <MetricCard icon={Receipt} label="Assessed in total" value={v(d.assessedCents)} />
              <MetricCard icon={CheckCircle2} label="Recovered so far" value={v(d.recoveredCents)} />
            </div>
            <Panel title="What is owed">
              <SimpleTable rows={d.debts} rowKey={(r) => r.id} empty={known ? "You owe nothing." : "Nothing to show."} columns={[
                { head: "Date", cell: (r) => when(r.createdAt) }, { head: "Type", cell: (r) => DEBT_LABELS[r.kind] ?? r.kind }, { head: "Note", cell: (r) => r.note ?? "—" },
                { head: "Order", cell: (r) => shortId(r.orderId) }, { head: "Amount", right: true, cell: (r) => money(r.amountCents) }, { head: "Recovered", right: true, cell: (r) => money(r.recoveredCents) },
                { head: "Left", right: true, cell: (r) => money(r.amountCents - r.recoveredCents) },
              ]} />
            </Panel>
            <Panel title="Recovery history">
              <SimpleTable rows={d.recoveries} rowKey={(r) => r.id} empty="Nothing has been recovered." columns={[
                { head: "Date", cell: (r) => when(r.createdAt) }, { head: "From order", cell: (r) => shortId(r.sourceOrderId) }, { head: "Recovered", right: true, cell: (r) => money(r.amountCents) },
              ]} />
            </Panel>
          </>
        )}
      </section>
    </AppShell>
  );
}
