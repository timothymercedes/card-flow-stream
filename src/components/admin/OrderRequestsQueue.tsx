import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK } from "@/lib/staffPortalRequest";
import { ORDER_REQUEST_OPEN_STATUS, URGENCY_LABEL, byUrgency, requestUrgency, type RequestUrgency } from "@/lib/orderRequests";
import { UserLink } from "./UserLink";

type Row = {
  id: string; orderId: string; orderNumber: string | null; title: string | null; amount: number | null; paid: boolean;
  requester: string; role: string; reason: string; submittedAt: string; status: string; resolvedAt: string | null; note: string | null; urgency: RequestUrgency;
};
const TONE: Record<RequestUrgency, string> = { urgent: "bg-destructive/15 text-destructive", high: "bg-primary/15 text-primary", normal: "bg-muted text-muted-foreground" };
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/**
 * The records behind "Order help requests": each one is a buyer or seller who asked PullBid Live to step in on an order.
 * Ordinary orders never appear here. Resolving one refreshes every staff count and badge.
 */
export function OrderRequestsQueue({ canDecide, onOpenMember }: { canDecide: boolean; onOpenMember?: (userId: string) => void }) {
  const client = useQueryClient();
  const [view, setView] = useState<"open" | "resolved">("open");
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useQuery({
    queryKey: ["order-requests", view], staleTime: 15_000, refetchInterval: 30_000, retry: false,
    queryFn: async (): Promise<{ rows: Row[]; total: number | null }> => {
      let q = supabase.from("order_cancellations").select("id,order_id,requested_by,requested_by_role,reason,status,created_at,resolved_at,admin_note", { count: "exact" })
        .setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).eq("admin_requested", true);
      q = view === "open" ? q.eq("status", ORDER_REQUEST_OPEN_STATUS).order("created_at", { ascending: true }) : q.neq("status", ORDER_REQUEST_OPEN_STATUS).order("resolved_at", { ascending: false });
      const r = await q.order("id", { ascending: true }).limit(150);
      if (r.error) throw r.error;
      const ids = [...new Set((r.data ?? []).map((c) => c.order_id))];
      const orders = ids.length ? await supabase.from("orders").select("id,order_number,title,amount,payment_status").in("id", ids) : { data: [], error: null };
      if (orders.error) throw orders.error;
      const byId = new Map((orders.data ?? []).map((o) => [o.id, o]));
      const now = Date.now();
      const rows = (r.data ?? []).map((c): Row => {
        const o = byId.get(c.order_id), paid = o?.payment_status === "paid";
        return { id: c.id, orderId: c.order_id, orderNumber: o?.order_number ?? null, title: o?.title ?? null, amount: o?.amount == null ? null : Number(o.amount), paid,
          requester: c.requested_by, role: c.requested_by_role, reason: c.reason ?? "", submittedAt: c.created_at, status: c.status, resolvedAt: c.resolved_at, note: c.admin_note,
          urgency: requestUrgency({ submittedAt: c.created_at, paid }, now) };
      });
      return { rows: view === "open" ? byUrgency(rows) : rows, total: r.count };
    },
  });
  async function resolve(row: Row) {
    if (note.trim().length < 3) { toast.error("Add a short note saying how this was resolved."); return; }
    setBusy(true);
    const { error } = await supabase.from("order_cancellations").update({ status: "resolved", admin_note: note.trim() }).eq("id", row.id).eq("status", ORDER_REQUEST_OPEN_STATUS);
    setBusy(false);
    if (error) { toast.error(error.message || "This request could not be marked resolved."); return; }
    toast.success("Request marked resolved.");
    setEditing(null); setNote("");
    await Promise.all([client.invalidateQueries({ queryKey: ["order-requests"] }), client.invalidateQueries({ queryKey: ["management-attention"] })]);
  }
  const rows = list.data?.rows ?? [];
  const pill = (on: boolean) => `min-h-9 rounded-full px-3 text-xs font-bold ${on ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`;
  return <section aria-label="Order help requests" data-testid="order-requests" className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => setView("open")} aria-pressed={view === "open"} className={pill(view === "open")}>Unresolved</button>
      <button type="button" onClick={() => setView("resolved")} aria-pressed={view === "resolved"} className={pill(view === "resolved")}>Resolved</button>
      <span className="ml-auto text-xs text-muted-foreground" data-testid="order-requests-total">{list.isPending ? "Loading…" : `${rows.length} shown · ${list.data?.total ?? "—"} matching`}</span>
    </div>
    <p className="text-xs text-muted-foreground">Only orders where a buyer or seller asked PullBid Live to step in. Purchases, shipments still to send, failed payments and deliveries are not listed here.</p>
    {list.isError && <p role="alert" className="text-sm text-destructive">Order help requests could not be loaded. Please try again.</p>}
    {!list.isPending && !list.isError && rows.length === 0 && <p className="pb-panel p-4 text-sm text-muted-foreground" data-testid="order-requests-empty">{view === "open" ? "No buyer or seller is waiting for staff help on an order." : "No resolved requests yet."}</p>}
    <ul className="space-y-2">{rows.map((row) => <li key={row.id} className="pb-panel p-3" data-testid="order-request">
      <div className="flex flex-wrap items-center gap-2">
        {view === "open" && <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${TONE[row.urgency]}`} data-testid="request-urgency">{URGENCY_LABEL[row.urgency]}</span>}
        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold" data-testid="request-status">{row.status === ORDER_REQUEST_OPEN_STATUS ? "Waiting for staff" : `${row.status[0]?.toUpperCase() ?? ""}${row.status.slice(1)}`}</span>
        {row.orderNumber && <span className="rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[11px] font-bold text-primary">{row.orderNumber}</span>}
        <span className="min-w-0 truncate text-sm font-bold">{row.title ?? "Order"}</span>
        {row.amount != null && <span className="text-xs text-muted-foreground">${row.amount.toFixed(2)} · {row.paid ? "paid" : "not paid"}</span>}
      </div>
      <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
        <div className="flex gap-1"><dt className="text-muted-foreground">Requested by</dt><dd className="min-w-0 font-semibold"><UserLink userId={row.requester} {...(onOpenMember ? { onOpen: onOpenMember } : {})} /> · {row.role}</dd></div>
        <div className="flex gap-1"><dt className="text-muted-foreground">Submitted</dt><dd className="font-semibold">{when(row.submittedAt)}</dd></div>
        <div className="flex gap-1 sm:col-span-2"><dt className="shrink-0 text-muted-foreground">Reason</dt><dd className="min-w-0 break-words font-semibold">{row.reason || "No reason given"}</dd></div>
        {row.resolvedAt && <div className="flex gap-1 sm:col-span-2"><dt className="shrink-0 text-muted-foreground">Resolved</dt><dd className="min-w-0 break-words font-semibold">{when(row.resolvedAt)}{row.note ? ` · ${row.note}` : ""}</dd></div>}
      </dl>
      <div className="mt-2 flex flex-wrap gap-2">
        {row.orderNumber && <Link to="/admin" search={{ tab: "lookup", q: row.orderNumber }} className="inline-flex min-h-10 items-center rounded-lg bg-muted px-3 text-xs font-bold">Open order</Link>}
        {view === "open" && canDecide && editing !== row.id && <button type="button" onClick={() => { setEditing(row.id); setNote(""); }} className="min-h-10 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground">Mark resolved</button>}
      </div>
      {editing === row.id && <div className="mt-2 space-y-2">
        <label className="block text-xs font-semibold" htmlFor={`resolve-${row.id}`}>How was this resolved?</label>
        <textarea id={`resolve-${row.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} className="w-full rounded-lg border border-border bg-background p-2 text-sm" />
        <div className="flex gap-2">
          <button type="button" disabled={busy} onClick={() => { void resolve(row); }} className="min-h-10 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-60">{busy ? "Saving…" : "Save and resolve"}</button>
          <button type="button" disabled={busy} onClick={() => setEditing(null)} className="min-h-10 rounded-lg bg-muted px-3 text-xs font-bold">Cancel</button>
        </div>
      </div>}
    </li>)}</ul>
  </section>;
}
