import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { decideOrderReturn, escalateOrderReturn, getOrderReturn, requestOrderReturn, retryOrderReturnLabel } from "@/lib/orderReturns.functions";
import { returnRequestProblem } from "@/lib/orderReturns";

const LABEL: Record<string, string> = {
  requested: "Waiting for the seller", approved: "Approved — preparing your return label", declined: "Return declined",
  label_ready: "Return label ready", in_transit: "Return on its way", delivered: "Delivered back — refund being sent",
  refund_pending: "Refund needs another check", refunded: "Return refunded", cancelled: "Return cancelled",
};
const when = (v: string | null | undefined) => v ? new Date(v).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—";

/** Buyer/seller return controls. The server decides eligibility, access, label purchase and refund; this only renders its answer. */
export function OrderReturnPanel({ order, role, onChanged }: { order: any; role: "buyer" | "seller"; onChanged?: () => void }) {
  const qc = useQueryClient();
  const read = useServerFn(getOrderReturn), request = useServerFn(requestOrderReturn), decide = useServerFn(decideOrderReturn), retry = useServerFn(retryOrderReturnLabel), escalate = useServerFn(escalateOrderReturn);
  const [asking, setAsking] = useState(false), [reason, setReason] = useState(""), [note, setNote] = useState("");
  const query = useQuery({ queryKey: ["order-return", order.id], queryFn: () => read({ data: { orderId: order.id } }), retry: false, staleTime: 10_000 });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["order-return", order.id] }); onChanged?.(); };
  const fail = (r: any) => { if (!r?.ok) { toast.error(r?.error ?? "The return could not be completed."); return true; } return false; };
  const requestM = useMutation({ mutationFn: (text: string) => request({ data: { orderId: order.id, reason: text } }), onSuccess: (r) => { if (!fail(r)) { toast.success("Return requested. The seller can now review it."); setAsking(false); setReason(""); refresh(); } }, onError: (e) => toast.error(e instanceof Error ? e.message : "The return could not be requested.") });
  const decideM = useMutation({ mutationFn: (decision: "approved" | "declined") => decide({ data: { returnId: row.id, decision, note: note.trim() || undefined } }), onSuccess: (r) => { if (!fail(r)) { if (r.ok && "labelError" in r && r.labelError) toast.error(r.labelError); else toast.success("Return decision saved."); setNote(""); refresh(); } }, onError: (e) => toast.error(e instanceof Error ? e.message : "The decision could not be saved.") });
  const retryM = useMutation({ mutationFn: () => retry({ data: { returnId: row.id } }), onSuccess: (r) => { if (!fail(r)) { toast.success("Return label ready."); refresh(); } }, onError: (e) => toast.error(e instanceof Error ? e.message : "The label could not be created.") });
  const escalateM = useMutation({ mutationFn: () => escalate({ data: { returnId: row.id } }), onSuccess: (r) => { if (!fail(r)) { toast.success("PullBid Live has been asked to review this return."); refresh(); } }, onError: (e) => toast.error(e instanceof Error ? e.message : "Help could not be requested.") });

  const row = query.data?.row;
  if (query.isPending) return null;
  if (!row && !query.data?.released) return null;
  if (!row && role === "seller") return null;
  if (!row && returnRequestProblem(order)) return null;
  const busy = requestM.isPending || decideM.isPending || retryM.isPending || escalateM.isPending;

  if (!row) return <div className="mt-2 rounded-lg border border-border p-3">
    <p className="text-xs font-semibold">Changed your mind? Ask for a return within 3 days of delivery.</p>
    {!asking ? <button type="button" onClick={() => setAsking(true)} className="mt-2 min-h-10 rounded-lg bg-muted px-3 text-xs font-bold">Request return</button> : <div className="mt-2 space-y-2">
      <label htmlFor={`return-reason-${order.id}`} className="block text-xs font-semibold">Why are you returning it?</label>
      <textarea id={`return-reason-${order.id}`} value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} className="w-full rounded-lg border border-border bg-background p-2 text-sm" />
      <p className="text-[11px] text-muted-foreground">The seller decides. Return postage always comes out of your refund.</p>
      <div className="flex gap-2"><button type="button" disabled={busy || reason.trim().length < 3} onClick={() => requestM.mutate(reason.trim())} className="min-h-10 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-50">{requestM.isPending ? "Sending…" : "Send return request"}</button><button type="button" onClick={() => setAsking(false)} className="min-h-10 rounded-lg bg-muted px-3 text-xs font-bold">Cancel</button></div>
    </div>}
  </div>;

  return <section aria-label="Order return" className="mt-2 rounded-lg border border-border p-3 text-xs" data-testid="order-return-panel">
    <div className="flex flex-wrap items-center gap-2"><span className="font-bold">Return</span><span className="rounded-full bg-muted px-2 py-0.5 font-semibold">{LABEL[row.status] ?? row.status}</span></div>
    <p className="mt-1 text-muted-foreground">Requested {when(row.requested_at)} · {row.reason}</p>
    {row.decision_note && <p className="mt-1">Decision note: {row.decision_note}</p>}
    {row.staff_requested && <p className="mt-1 font-semibold text-primary">PullBid Live is reviewing this return.</p>}
    {row.label_url && <a href={row.label_url} target="_blank" rel="noreferrer" className="mt-2 inline-flex min-h-10 items-center rounded-lg bg-primary px-3 font-bold text-primary-foreground">Open return label</a>}
    {row.label_postage_cents != null && <p className="mt-2">Return postage withheld from your refund: ${(Number(row.label_postage_cents) / 100).toFixed(2)}</p>}
    {row.refund_cents != null && <p className="mt-1 font-semibold">Buyer refund: ${(Number(row.refund_cents) / 100).toFixed(2)}</p>}
    {row.status === "approved" && !row.label_url && <div className="mt-2 space-y-2"><p className="text-muted-foreground">The return was approved, but its label is not ready yet.</p><button type="button" disabled={busy} onClick={() => retryM.mutate()} className="min-h-10 rounded-lg bg-muted px-3 font-bold disabled:opacity-50">{retryM.isPending ? "Checking…" : "Try return label again"}</button></div>}
    {role === "seller" && row.status === "requested" && <div className="mt-3 space-y-2"><label htmlFor={`return-note-${row.id}`} className="block font-semibold">Decision note (required to decline)</label><textarea id={`return-note-${row.id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} className="w-full rounded-lg border border-border bg-background p-2" /><div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={() => decideM.mutate("approved")} className="min-h-10 rounded-lg bg-primary px-3 font-bold text-primary-foreground disabled:opacity-50">Approve return</button><button type="button" disabled={busy || note.trim().length < 3} onClick={() => decideM.mutate("declined")} className="min-h-10 rounded-lg bg-destructive/15 px-3 font-bold text-destructive disabled:opacity-50">Decline</button></div><p className="text-[11px] text-muted-foreground">Approving prepares an EasyPost return label. The refund waits until the carrier confirms delivery back to you.</p></div>}
    {!row.staff_requested && !["refunded", "cancelled"].includes(row.status) && <button type="button" disabled={busy} onClick={() => escalateM.mutate()} className="mt-2 min-h-9 text-xs font-semibold text-primary underline disabled:opacity-50">Ask PullBid Live to step in</button>}
  </section>;
}
