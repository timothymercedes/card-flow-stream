import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK } from "@/lib/staffPortalRequest";
import { URGENCY_LABEL, byUrgency, requestUrgency, type RequestUrgency } from "@/lib/orderRequests";
import { decideOrderReturn } from "@/lib/orderReturns.functions";
import { UserLink } from "./UserLink";

type Row = { id: string; orderId: string; orderNumber: string | null; title: string | null; buyerId: string; sellerId: string; reason: string; status: string; requestedAt: string; paid: boolean; amount: number | null; note: string | null; postage: number | null; refund: number | null; urgency: RequestUrgency };
const TONE: Record<RequestUrgency, string> = { urgent: "bg-destructive/15 text-destructive", high: "bg-primary/15 text-primary", normal: "bg-muted text-muted-foreground" };
const OPEN = ["requested", "approved", "label_ready", "in_transit", "delivered", "refund_pending"];
const missing = (e: any) => e?.code === "PGRST205" || e?.code === "42P01" || /does not exist|schema cache/i.test(e?.message ?? "");
const when = (v: string) => new Date(v).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Only escalated returns. A routine buyer/seller return never enters this queue or the staff badge. */
export function OrderReturnsQueue({ canDecide, onOpenMember }: { canDecide: boolean; onOpenMember?: (userId: string) => void }) {
  const qc = useQueryClient();
  const decide = useServerFn(decideOrderReturn);
  const [view, setView] = useState<"open" | "resolved">("open"), [editing, setEditing] = useState<string | null>(null), [decision, setDecision] = useState<"approved" | "declined">("approved"), [note, setNote] = useState("");
  const list = useQuery({ queryKey: ["order-returns", view], staleTime: 15_000, refetchInterval: 30_000, retry: false, queryFn: async (): Promise<{ installed: boolean; rows: Row[]; total: number | null }> => {
    let q = (supabase as any).from("order_returns").select("id,order_id,buyer_id,seller_id,reason,status,requested_at,decision_note,label_postage_cents,refund_cents", { count: "exact" }).setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).eq("staff_requested", true);
    q = view === "open" ? q.in("status", OPEN).order("requested_at", { ascending: true }) : q.in("status", ["refunded", "declined", "cancelled"]).order("requested_at", { ascending: false });
    const r = await q.order("id", { ascending: true }).limit(150);
    if (r.error) { if (missing(r.error)) return { installed: false, rows: [], total: 0 }; throw r.error; }
    const ids = [...new Set((r.data ?? []).map((x: any) => x.order_id))] as string[];
    const orders = ids.length ? await supabase.from("orders").select("id,order_number,title,amount,payment_status,status").in("id", ids) : { data: [], error: null };
    if (orders.error) throw orders.error;
    const byId = new Map((orders.data ?? []).map((o) => [o.id, o]));
    const rows = (r.data ?? []).map((x: any): Row => { const o = byId.get(x.order_id); return { id: x.id, orderId: x.order_id, orderNumber: o?.order_number ?? null, title: o?.title ?? null, buyerId: x.buyer_id, sellerId: x.seller_id, reason: x.reason, status: x.status, requestedAt: x.requested_at, paid: o?.payment_status === "paid", amount: o?.amount == null ? null : Number(o.amount), note: x.decision_note, postage: x.label_postage_cents, refund: x.refund_cents, urgency: requestUrgency({ submittedAt: x.requested_at, paid: o?.payment_status === "paid" }, Date.now()) }; });
    return { installed: true, rows: view === "open" ? byUrgency(rows) : rows, total: r.count };
  } });
  const decideM = useMutation({ mutationFn: (input: { id: string; decision: "approved" | "declined"; note: string }) => decide({ data: { returnId: input.id, decision: input.decision, note: input.note } }), onSuccess: async (r) => { if (!r.ok) { toast.error(r.error); return; } if (r.labelError) toast.error(r.labelError); else toast.success("Return decision saved."); setEditing(null); setNote(""); await Promise.all([qc.invalidateQueries({ queryKey: ["order-returns"] }), qc.invalidateQueries({ queryKey: ["management-attention"] })]); }, onError: (e) => toast.error(e instanceof Error ? e.message : "The decision could not be saved.") });
  const rows = list.data?.rows ?? [];
  const pill = (on: boolean) => `min-h-9 rounded-full px-3 text-xs font-bold ${on ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`;
  return <section aria-label="Escalated return reviews" data-testid="order-returns" className="space-y-2">
    <div className="flex flex-wrap items-center gap-2"><button type="button" onClick={() => setView("open")} aria-pressed={view === "open"} className={pill(view === "open")}>Unresolved</button><button type="button" onClick={() => setView("resolved")} aria-pressed={view === "resolved"} className={pill(view === "resolved")}>Resolved</button><span className="ml-auto text-xs text-muted-foreground">{list.isPending ? "Loading…" : `${rows.length} shown · ${list.data?.total ?? "—"} matching`}</span></div>
    <p className="text-xs text-muted-foreground">Only returns a buyer or seller asked PullBid Live to review. Routine return requests stay between buyer and seller.</p>
    {list.data && !list.data.installed && <p className="pb-panel p-4 text-sm text-muted-foreground">Return reviews are prepared but not switched on yet.</p>}
    {list.isError && <p role="alert" className="text-sm text-destructive">Escalated returns could not be loaded. Please try again.</p>}
    {list.data?.installed && rows.length === 0 && <p className="pb-panel p-4 text-sm text-muted-foreground">{view === "open" ? "No return is waiting for staff review." : "No resolved return reviews yet."}</p>}
    <ul className="space-y-2">{rows.map((row) => <li key={row.id} className="pb-panel p-3" data-testid="order-return-case">
      <div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${TONE[row.urgency]}`}>{URGENCY_LABEL[row.urgency]}</span><span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold">{row.status}</span>{row.orderNumber && <span className="rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[11px] font-bold text-primary">{row.orderNumber}</span>}<span className="text-sm font-bold">{row.title ?? "Order"}</span>{row.amount != null && <span className="text-xs text-muted-foreground">${row.amount.toFixed(2)}</span>}</div>
      <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2"><div className="flex gap-1"><dt className="text-muted-foreground">Buyer</dt><dd><UserLink userId={row.buyerId} {...(onOpenMember ? { onOpen: onOpenMember } : {})} /></dd></div><div className="flex gap-1"><dt className="text-muted-foreground">Seller</dt><dd><UserLink userId={row.sellerId} {...(onOpenMember ? { onOpen: onOpenMember } : {})} /></dd></div><div className="flex gap-1"><dt className="text-muted-foreground">Submitted</dt><dd>{when(row.requestedAt)}</dd></div><div className="flex gap-1"><dt className="text-muted-foreground">Reason</dt><dd>{row.reason}</dd></div>{row.postage != null && <div className="flex gap-1"><dt className="text-muted-foreground">Return postage</dt><dd>${(row.postage / 100).toFixed(2)} withheld</dd></div>}{row.refund != null && <div className="flex gap-1"><dt className="text-muted-foreground">Refund</dt><dd>${(row.refund / 100).toFixed(2)}</dd></div>}</dl>
      <div className="mt-2 flex flex-wrap gap-2">{row.orderNumber && <Link to="/admin" search={{ tab: "lookup", q: row.orderNumber }} className="inline-flex min-h-10 items-center rounded-lg bg-muted px-3 text-xs font-bold">Open order</Link>}{view === "open" && canDecide && row.status === "requested" && editing !== row.id && <><button type="button" onClick={() => { setEditing(row.id); setDecision("approved"); setNote(""); }} className="min-h-10 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground">Approve return</button><button type="button" onClick={() => { setEditing(row.id); setDecision("declined"); setNote(""); }} className="min-h-10 rounded-lg bg-destructive/15 px-3 text-xs font-bold text-destructive">Deny</button></>}</div>
      {editing === row.id && <div className="mt-2 space-y-2"><p className="text-xs text-muted-foreground">{decision === "approved" ? "Approval prepares an EasyPost return label. The buyer's refund waits for carrier-confirmed delivery back to the seller." : "Denying keeps the sale as it is. No money moves."}</p><label htmlFor={`return-staff-note-${row.id}`} className="block text-xs font-semibold">Reason for this decision</label><textarea id={`return-staff-note-${row.id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} className="w-full rounded-lg border border-border bg-background p-2 text-sm" /><div className="flex gap-2"><button type="button" disabled={decideM.isPending || note.trim().length < 3} onClick={() => decideM.mutate({ id: row.id, decision, note: note.trim() })} className="min-h-10 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-50">{decideM.isPending ? "Saving…" : decision === "approved" ? "Approve return" : "Deny return"}</button><button type="button" onClick={() => setEditing(null)} className="min-h-10 rounded-lg bg-muted px-3 text-xs font-bold">Cancel</button></div></div>}
    </li>)}</ul>
  </section>;
}
