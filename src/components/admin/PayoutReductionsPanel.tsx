import { PagedRecords } from '@/components/admin/ManagementKit';
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { getPayoutReductionsFn } from "@/lib/trustSafety.functions";
import { RELIEF_INCIDENT_KINDS, reliefReviewProblem } from "@/lib/payoutRestriction";

type Overview = Awaited<ReturnType<typeof getPayoutReductionsFn>>;
const KINDS = [{ id: "refund", label: "Refund" }, { id: "dispute", label: "Dispute" }, { id: "late", label: "Late shipment" }, { id: "insurance", label: "Shipping insurance claim" }] as const;
const ENDED: Record<string, string> = { resolved: "Ended by itself: the reasons no longer apply", level_changed: "Replaced by a different level", appeal_approved: "Ended by an approved appeal" };
const ORDER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Owner and Administrators: every temporary payout reduction, its grounds, and the orders recorded as outside a seller's control. Records are permanent. */
export function PayoutReductionsPanel() {
  const load = useServerFn(getPayoutReductionsFn);
  const [data, setData] = useState<Overview | null>(null);
  const [orderId, setOrderId] = useState("");
  const [kind, setKind] = useState<(typeof KINDS)[number]["id"]>("refund");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = () => { load().then(setData, () => setData({ reductions: [], exclusions: [] })); };
  useEffect(refresh, [load]);

  const exclude = async () => {
    if (!ORDER_ID.test(orderId.trim())) return toast.error("Paste the order's full ID");
    if (reason.trim().length < 10) return toast.error("Write why this was outside the seller's control (10+ characters)");
    setBusy(true);
    const { error } = await (supabase as any).rpc("exclude_order_from_seller_risk", { _order: orderId.trim(), _kind: kind, _reason: reason.trim() });
    setBusy(false);
    if (error) return toast.error(/one_active/.test(error.message) ? "This order is already recorded." : /authorization/i.test(error.message) ? "Enter your personal staff code first." : /different staff/i.test(error.message) ? "A different staff member must review your own order." : "Couldn't record this. Nothing was changed.");
    toast.success("Recorded. The seller's share was rechecked.");
    setOrderId(""); setReason(""); refresh();
  };

  // A documented review of a serious new incident during the 30 days after an approved appeal.
  const [reviewFor, setReviewFor] = useState<string | null>(null);
  const [incidentKind, setIncidentKind] = useState<(typeof RELIEF_INCIDENT_KINDS)[number]["id"]>("chargeback");
  const [incidentAt, setIncidentAt] = useState("");
  const [incidentOrder, setIncidentOrder] = useState("");
  const [incidentNote, setIncidentNote] = useState("");
  const review = async (r: Overview["reductions"][number]) => {
    const when = Date.parse(incidentAt);
    const problem = reliefReviewProblem({ note: incidentNote, incidentAtMs: when, approvedAtMs: Date.parse(r.endedAt ?? ""), nowMs: Date.now() });
    if (problem) return toast.error(problem);
    if (incidentOrder.trim() && !ORDER_ID.test(incidentOrder.trim())) return toast.error("Paste the order's full ID, or leave it empty");
    setBusy(true);
    const { error } = await (supabase as any).rpc("review_payout_relief", { _seller: r.sellerId, _incident_kind: incidentKind, _incident_at: new Date(when).toISOString(), _order: incidentOrder.trim() || null, _note: incidentNote.trim() });
    setBusy(false);
    if (error) return toast.error(/authorization/i.test(error.message) ? "Enter your personal staff code first." : /different staff/i.test(error.message) ? "A different staff member must review your own account." : /after the appeal/i.test(error.message) ? "The incident must have happened after the appeal was approved." : /not one of this seller/i.test(error.message) ? "That order is not one of this seller's." : /no appeal protection/i.test(error.message) ? "This protection period has already ended." : "Couldn't record this. Nothing was changed.");
    toast.success("Recorded. The seller was told and their share was rechecked.");
    setReviewFor(null); setIncidentAt(""); setIncidentOrder(""); setIncidentNote(""); refresh();
  };
  const protectedNow = (r: Overview["reductions"][number]) => r.endReason === "appeal_approved" && !!r.reliefUntil && Date.parse(r.reliefUntil) > Date.now() && !r.review;

  const open = (data?.reductions ?? []).filter((r) => !r.endedAt);
  const past = (data?.reductions ?? []).filter((r) => r.endedAt);

  return (
    <section className="rounded-xl bg-card p-3 ring-1 ring-border md:col-span-2" data-testid="payout-reductions">
      <p className="text-xs font-bold">Temporary payout reductions ({data ? open.length : "…"} active)</p>
      <p className="mb-2 text-[11px] text-muted-foreground">A seller's share drops to 30% or 10% only while documented refund, dispute, late-shipment or fraud grounds exist, and returns to 100% by itself. These records cannot be edited or deleted.</p>
      {data && open.length === 0 && <p className="py-3 text-center text-[11px] text-muted-foreground">No seller is reduced right now.</p>}
      <ul className="space-y-2">
        <PagedRecords rows={[...open, ...past.slice(0, 20)]} as="li" label="reductions">{(page) => page.map((r) => (
          <li key={r.id} className="rounded-lg bg-muted/40 p-2">
            <p className="text-[11px] text-muted-foreground">{r.username ? `@${r.username}` : "Seller"} · <span className="font-bold">{r.pct}%</span> · since {new Date(r.startedAt).toLocaleDateString()}{r.endedAt ? ` · ended ${new Date(r.endedAt).toLocaleDateString()}` : " · active"}</p>
            <p className="mt-1 text-xs">{r.reasons.join(". ")}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">Last 90 days: {r.metrics["paid_orders"] ?? "?"} paid orders · {r.metrics["refunds_counted"] ?? 0} refunds · {r.metrics["disputes_counted"] ?? 0} disputes · {r.metrics["late_counted"] ?? 0} late · {r.metrics["unscanned_labels"] ?? 0} unscanned labels · {r.metrics["insurance_claims_90d"] ?? 0} insurance claims</p>
            {r.endReason && <p className="mt-1 text-[11px] italic text-muted-foreground">{ENDED[r.endReason] ?? "Ended"}{r.endNote ? `: ${r.endNote}` : ""}</p>}
            {r.review && <p className="mt-1 text-[11px] text-muted-foreground">Protection ended early on {new Date(r.review.createdAt).toLocaleDateString()} after a documented review ({RELIEF_INCIDENT_KINDS.find((k) => k.id === r.review!.kind)?.label ?? "Serious incident"}): {r.review.note}</p>}
            {protectedNow(r) && (
              <div className="mt-2 rounded-md bg-background p-2" data-testid="payout-protection-row">
                <p className="text-[11px] font-semibold">Protected at 100% until {new Date(r.reliefUntil!).toLocaleDateString()} (30 days after the approved appeal)</p>
                {reviewFor !== r.id ? (
                  <button onClick={() => setReviewFor(r.id)} className="mt-1 rounded-md bg-muted px-2 py-1 text-[11px] font-bold">Record a serious new incident</button>
                ) : (
                  <div className="mt-2 space-y-2">
                    <p className="text-[11px] text-muted-foreground">Use this only for a serious incident that happened after the appeal was approved. It ends the protection early; the seller is told, their current record then decides their share, and they can appeal. The record is permanent.</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="text-[11px] font-semibold">Incident
                        <select value={incidentKind} onChange={(e) => setIncidentKind(e.target.value as typeof incidentKind)} className="mt-1 block w-full rounded-md border bg-background p-1.5 text-xs font-normal">
                          {RELIEF_INCIDENT_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                        </select>
                      </label>
                      <label className="text-[11px] font-semibold">When it happened
                        <input type="datetime-local" value={incidentAt} onChange={(e) => setIncidentAt(e.target.value)} className="mt-1 block w-full rounded-md border bg-background p-1.5 text-xs font-normal" />
                      </label>
                    </div>
                    <label className="block text-[11px] font-semibold">Order ID (optional)
                      <input value={incidentOrder} onChange={(e) => setIncidentOrder(e.target.value)} className="mt-1 w-full rounded-md border bg-background p-1.5 text-xs font-normal" />
                    </label>
                    <label className="block text-[11px] font-semibold">What happened and the evidence
                      <textarea value={incidentNote} onChange={(e) => setIncidentNote(e.target.value)} maxLength={1000} rows={2} className="mt-1 w-full rounded-md border bg-background p-1.5 text-xs font-normal" />
                    </label>
                    <div className="flex gap-2">
                      <button disabled={busy} onClick={() => void review(r)} className="rounded-md bg-primary px-2 py-1 text-[11px] font-bold text-primary-foreground">{busy ? "Saving…" : "Record review"}</button>
                      <button onClick={() => setReviewFor(null)} className="rounded-md bg-muted px-2 py-1 text-[11px] font-bold">Cancel</button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </li>
        ))}</PagedRecords>
      </ul>

      <div className="mt-3 rounded-lg bg-muted/40 p-2">
        <p className="text-xs font-bold">Record an order as outside the seller's control</p>
        <p className="mb-2 text-[11px] text-muted-foreground">That order's refund, dispute, late shipment or insurance claim is then not counted against the seller, and their share is rechecked at once.</p>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_auto]">
          <label className="min-w-0 text-[11px] font-semibold">Order ID
            <input value={orderId} onChange={(e) => setOrderId(e.target.value)} className="mt-1 w-full rounded-md border bg-background p-1.5 text-xs font-normal" placeholder="00000000-0000-0000-0000-000000000000" />
          </label>
          <label className="text-[11px] font-semibold">What happened
            <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="mt-1 block w-full rounded-md border bg-background p-1.5 text-xs font-normal">
              {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
            </select>
          </label>
        </div>
        <label className="mt-2 block text-[11px] font-semibold">Why it was outside the seller's control
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} rows={2} className="mt-1 w-full rounded-md border bg-background p-1.5 text-xs font-normal" />
        </label>
        <button disabled={busy} onClick={exclude} className="mt-2 rounded-md bg-primary px-2 py-1 text-[11px] font-bold text-primary-foreground">{busy ? "Saving…" : "Record"}</button>
        {(data?.exclusions.length ?? 0) > 0 && (
          <ul className="mt-2 space-y-1">
            <PagedRecords rows={data!.exclusions.slice(0, 20)} as="li" label="exclusions">{(page) => page.map((x) => (
              <li key={x.id} className="text-[11px] text-muted-foreground">{new Date(x.createdAt).toLocaleDateString()} · {x.username ? `@${x.username}` : "Seller"} · {x.kind} · {x.reason}{x.revokedAt ? " · withdrawn" : ""}</li>
            ))}</PagedRecords>
          </ul>
        )}
      </div>
    </section>
  );
}
