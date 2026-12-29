import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK } from "@/lib/staffPortalRequest";
import { EXCEPTION_REASON, EXCEPTION_RESOLUTION, URGENCY_LABEL, byUrgency, exceptionUrgency, sourceMissing, type OrderExceptionKind, type RequestUrgency } from "@/lib/orderRequests";
import { UserLink } from "./UserLink";

type Case = { id: string; order_id: string; kind: OrderExceptionKind; seller_id: string; due_at: string; opened_at: string; resolved_at: string | null; resolution: string | null; resolution_note: string | null };
type Row = Case & { orderNumber: string | null; title: string | null; amount: number | null; urgency: RequestUrgency; submittedAt: string };
const TONE: Record<RequestUrgency, string> = { urgent: "bg-destructive/15 text-destructive", high: "bg-primary/15 text-primary", normal: "bg-muted text-muted-foreground" };
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/**
 * The records behind "Overdue shipments and refunds due": orders past their own ship-by time and paid orders cancelled
 * without a refund. Each case is opened once by the hourly shipping step and closes itself when the order ships, is
 * cancelled, is refunded or gets a later ship-by time; an Owner or Admin can also close it with a note.
 */
export function OrderExceptionsQueue({ canDecide }: { canDecide: boolean }) {
  const client = useQueryClient();
  const [view, setView] = useState<"open" | "closed">("open");
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useQuery({
    queryKey: ["order-exceptions", view], staleTime: 15_000, refetchInterval: 30_000, retry: false,
    queryFn: async (): Promise<{ rows: Row[]; total: number | null; installed: boolean }> => {
      let q = (supabase as any).from("order_staff_exceptions").select("id,order_id,kind,seller_id,due_at,opened_at,resolved_at,resolution,resolution_note", { count: "exact" }).setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK);
      q = view === "open" ? q.is("resolved_at", null).order("due_at", { ascending: true }) : q.not("resolved_at", "is", null).order("resolved_at", { ascending: false });
      const r = await q.order("id", { ascending: true }).limit(150);
      if (r.error) { if (sourceMissing(r)) return { rows: [], total: 0, installed: false }; throw r.error; }
      const cases = (r.data ?? []) as Case[];
      const ids = [...new Set(cases.map((c) => c.order_id))];
      const orders = ids.length ? await supabase.from("orders").select("id,order_number,title,amount").in("id", ids) : { data: [], error: null };
      // Order details need the personal staff code; without them the case still lists with its order reference.
      const byId = new Map((orders.data ?? []).map((o) => [o.id, o]));
      const now = Date.now();
      const rows = cases.map((c): Row => {
        const o = byId.get(c.order_id);
        return { ...c, orderNumber: o?.order_number ?? null, title: o?.title ?? null, amount: o?.amount == null ? null : Number(o.amount), submittedAt: c.opened_at,
          urgency: exceptionUrgency({ kind: c.kind, dueAt: c.due_at, openedAt: c.opened_at }, now) };
      });
      return { rows: view === "open" ? byUrgency(rows) : rows, total: r.count ?? null, installed: true };
    },
  });
  async function resolve(row: Row) {
    if (note.trim().length < 3) { toast.error("Add a short note saying how this was resolved."); return; }
    setBusy(true);
    const { data, error } = await (supabase as any).rpc("staff_resolve_order_exception", { _id: row.id, _note: note.trim() });
    setBusy(false);
    if (error) { toast.error(error.message || "This case could not be marked resolved."); return; }
    toast.success(data ? "Case marked resolved." : "This case was already closed.");
    setEditing(null); setNote("");
    await Promise.all([client.invalidateQueries({ queryKey: ["order-exceptions"] }), client.invalidateQueries({ queryKey: ["management-attention"] })]);
  }
  const rows = list.data?.rows ?? [];
  const pill = (on: boolean) => `min-h-9 rounded-full px-3 text-xs font-bold ${on ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`;
  return <section aria-label="Overdue shipments and refunds due" data-testid="order-exceptions" className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => setView("open")} aria-pressed={view === "open"} className={pill(view === "open")}>Open</button>
      <button type="button" onClick={() => setView("closed")} aria-pressed={view === "closed"} className={pill(view === "closed")}>Closed</button>
      <span className="ml-auto text-xs text-muted-foreground">{list.isPending ? "Loading…" : `${rows.length} shown · ${list.data?.total ?? "—"} matching`}</span>
    </div>
    <p className="text-xs text-muted-foreground">Orders past their own ship-by time that have not shipped, and paid orders cancelled without a refund. Local Pickup orders and orders still inside their ship-by time are not listed.</p>
    {list.isError && <p role="alert" className="text-sm text-destructive">These cases could not be loaded. Please try again.</p>}
    {list.data && !list.data.installed && <p className="pb-panel p-4 text-sm text-muted-foreground" data-testid="order-exceptions-not-installed">Overdue-shipment tracking is prepared but not switched on yet. It starts once the Owner approves its database change.</p>}
    {list.data?.installed && rows.length === 0 && <p className="pb-panel p-4 text-sm text-muted-foreground" data-testid="order-exceptions-empty">{view === "open" ? "No order is past its ship-by time, and no cancelled paid order is waiting for a refund." : "No closed cases yet."}</p>}
    <ul className="space-y-2">{rows.map((row) => <li key={row.id} className="pb-panel p-3" data-testid="order-exception">
      <div className="flex flex-wrap items-center gap-2">
        {view === "open" && <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${TONE[row.urgency]}`} data-testid="exception-urgency">{URGENCY_LABEL[row.urgency]}</span>}
        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold" data-testid="exception-status">{row.resolution ? EXCEPTION_RESOLUTION[row.resolution] ?? "Closed" : "Open"}</span>
        <span className="rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[11px] font-bold text-primary">{row.orderNumber ?? `Order ${row.order_id.slice(0, 8)}`}</span>
        {row.title && <span className="min-w-0 truncate text-sm font-bold">{row.title}</span>}
        {row.amount != null && <span className="text-xs text-muted-foreground">${row.amount.toFixed(2)}</span>}
      </div>
      <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
        <div className="flex gap-1 sm:col-span-2"><dt className="shrink-0 text-muted-foreground">Reason</dt><dd className="min-w-0 break-words font-semibold">{EXCEPTION_REASON[row.kind] ?? row.kind}</dd></div>
        <div className="flex gap-1"><dt className="text-muted-foreground">Seller</dt><dd className="min-w-0 font-semibold"><UserLink userId={row.seller_id} /></dd></div>
        <div className="flex gap-1"><dt className="text-muted-foreground">Opened</dt><dd className="font-semibold">{when(row.opened_at)}</dd></div>
        {row.kind === "overdue_shipment" && <div className="flex gap-1"><dt className="text-muted-foreground">Ship-by time</dt><dd className="font-semibold">{when(row.due_at)}</dd></div>}
        {row.resolved_at && <div className="flex gap-1 sm:col-span-2"><dt className="shrink-0 text-muted-foreground">Closed</dt><dd className="min-w-0 break-words font-semibold">{when(row.resolved_at)}{row.resolution_note ? ` · ${row.resolution_note}` : ""}</dd></div>}
      </dl>
      <div className="mt-2 flex flex-wrap gap-2">
        {row.orderNumber && <Link to="/admin" search={{ tab: "lookup", q: row.orderNumber }} className="inline-flex min-h-10 items-center rounded-lg bg-muted px-3 text-xs font-bold">Open order</Link>}
        {view === "open" && canDecide && editing !== row.id && <button type="button" onClick={() => { setEditing(row.id); setNote(""); }} className="min-h-10 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground">Mark resolved</button>}
      </div>
      {editing === row.id && <div className="mt-2 space-y-2">
        <label className="block text-xs font-semibold" htmlFor={`resolve-case-${row.id}`}>How was this resolved?</label>
        <textarea id={`resolve-case-${row.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} className="w-full rounded-lg border border-border bg-background p-2 text-sm" />
        <div className="flex gap-2">
          <button type="button" disabled={busy} onClick={() => { void resolve(row); }} className="min-h-10 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-60">{busy ? "Saving…" : "Save and resolve"}</button>
          <button type="button" disabled={busy} onClick={() => setEditing(null)} className="min-h-10 rounded-lg bg-muted px-3 text-xs font-bold">Cancel</button>
        </div>
      </div>}
    </li>)}</ul>
  </section>;
}
