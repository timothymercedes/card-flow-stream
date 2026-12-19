import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { BadgeDollarSign, CheckCircle2, Lock, Receipt } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { EmptyPanel, MetricCard, PageTitle, Panel } from "@/components/PageKit";
import { ProgrammeNotice, SimpleTable, shortId, useServerLoad, when } from "@/components/pickup/PickupKit";
import { useAuth } from "@/hooks/useAuth";
import { getSellerDebtFn } from "@/lib/pickupCenter.functions";
import { DEBT_LABELS, money } from "@/lib/pickupCenter";
import { disputeShippingShortfallFn, getMyShippingShortfallsFn } from "@/lib/shippingShortfall.functions";
import { PostageOwedPanel } from "@/components/seller/PostageOwedPanel";
import { SHORTFALL_ORIGIN, shortfallOwedCents, shortfallStatus, type ShippingShortfallRow } from "@/lib/shippingShortfall";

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
            {d.fee && d.fee.feeCents > 0 && (
              <Panel title="One-time seller verification fee">
                <p className="text-sm text-muted-foreground">
                  {d.fee.assessed
                    ? `The one-time ${money(d.fee.feeCents)} fee was recorded${d.fee.assessedAt ? ` on ${when(d.fee.assessedAt)}` : ""}. ${d.fee.recoveredCents >= d.fee.feeCents ? "It has been recovered in full from your earnings and will never be charged again." : `${money(d.fee.recoveredCents)} has been recovered from your earnings so far. It is never charged twice.`}`
                    : `A one-time ${money(d.fee.feeCents)} fee applies once your shipped Marketplace and Live sales reach ${money(d.fee.thresholdCents)}. Your shipped sales so far: ${money(d.fee.qualifyingCents)}. Nothing is charged up front, it is taken from future earnings only, and Local Pickup sales never count.`}
                </p>
              </Panel>
            )}
            <Panel title="What is owed">
              <SimpleTable rows={d.debts} rowKey={(r) => r.id} empty={known ? "You owe nothing." : "Nothing to show."} columns={[
                { head: "Date", cell: (r) => when(r.createdAt) }, { head: "Type", cell: (r) => DEBT_LABELS[r.kind] ?? r.kind }, { head: "Note", cell: (r) => r.note ?? "—" },
                { head: "Order", cell: (r) => shortId(r.orderId) }, { head: "Amount", right: true, cell: (r) => money(r.amountCents) }, { head: "Recovered", right: true, cell: (r) => money(r.recoveredCents) },
                { head: "Left", right: true, cell: (r) => money(r.amountCents - r.recoveredCents) },
              ]} />
            </Panel>
            <PostageOwedPanel />
            <ShippingDifferences />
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

/** The seller's own shipping cost differences, itemized, with the dispute action the database allows. */
function ShippingDifferences() {
  const read = useServerFn(getMyShippingShortfallsFn);
  const dispute = useServerFn(disputeShippingShortfallFn);
  const { data, failed, reload } = useServerLoad(() => read(), true);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  if (failed) return <Panel title="Shipping cost differences"><p role="alert" className="py-4 text-center text-xs text-destructive">Couldn't load shipping cost differences.</p></Panel>;
  if (!data?.installed) return null;
  const send = async (row: ShippingShortfallRow) => {
    setBusy(true); setMessage(null);
    try {
      const r = await dispute({ data: { orderId: row.orderId, note } });
      if (r.ok) { setOpen(null); setNote(""); setMessage("Dispute sent. Nothing is charged while it is reviewed."); reload(); } else setMessage(r.message);
    } catch { setMessage("The dispute could not be sent. Please try again."); }
    setBusy(false);
  };
  return (
    <Panel title="Shipping cost differences">
      <p className="mb-2 text-xs text-muted-foreground">When a label costs more than the buyer paid for shipping, the difference is yours unless a review finds a PullBid Live error. You can dispute it before anything is recovered.</p>
      {data.heldCents > 0 && <p role="status" className="mb-2 rounded-md border border-border bg-muted/40 p-2 text-xs font-semibold">{money(data.heldCents)} of your earnings is being held for a shipping cost difference you can still dispute. It is not a deduction: anything that turns out not to be owed is added back to your next earnings.</p>}
      {data.creditCents > 0 && <p role="status" className="mb-2 rounded-md border border-border bg-muted/40 p-2 text-xs font-semibold">{money(data.creditCents)} from a returned shipping cost difference will be added to your next earnings.</p>}
      {message && <p role="status" className="mb-2 text-xs font-semibold">{message}</p>}
      <SimpleTable rows={data.rows} rowKey={(r) => r.orderId} empty="No shipping cost differences." columns={[
        { head: "Date", cell: (r) => when(r.openedAt) }, { head: "Order", cell: (r) => shortId(r.orderId) },
        { head: "Reason", cell: (r) => <>{SHORTFALL_ORIGIN[r.origin] ?? r.origin}{r.explanation && <span className="mt-1 block text-muted-foreground">{r.explanation}</span>}</> },
        { head: "Buyer paid", right: true, cell: (r) => money(r.buyerShippingCents) }, { head: "Label", right: true, cell: (r) => money(r.labelChargeCents) },
        { head: "Difference", right: true, cell: (r) => money(r.shortfallCents) }, { head: "Settled", right: true, cell: (r) => money(r.settledCents) },
        { head: "Still owed", right: true, cell: (r) => money(shortfallOwedCents(r)) },
        { head: "Status", cell: (r) => (
          <div className="min-w-[10rem] space-y-1">
            <span>{shortfallStatus(r)}</span>
            {r.canDispute && open !== r.orderId && <button type="button" className="block font-semibold text-primary underline" onClick={() => { setOpen(r.orderId); setNote(""); setMessage(null); }}>Dispute</button>}
            {open === r.orderId && (
              <div className="space-y-1">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground" htmlFor={`dispute-${r.orderId}`}>Why is this wrong?</label>
                <textarea id={`dispute-${r.orderId}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={3} className="w-full rounded-md border border-border bg-background p-2 text-xs" />
                <div className="flex gap-2">
                  <button type="button" disabled={busy || note.trim().length < 10} onClick={() => send(r)} className="rounded-md bg-primary px-2 py-1 font-semibold text-primary-foreground disabled:opacity-50">{busy ? "Sending…" : "Send dispute"}</button>
                  <button type="button" disabled={busy} onClick={() => setOpen(null)} className="rounded-md border border-border px-2 py-1">Cancel</button>
                </div>
              </div>
            )}
          </div>
        ) },
      ]} />
    </Panel>
  );
}
