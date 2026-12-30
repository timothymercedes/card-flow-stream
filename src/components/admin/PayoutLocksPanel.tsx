import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK } from "@/lib/staffPortalRequest";
import { lockHoldsMoney, lockReleaseProblem } from "@/lib/payoutLocks";
import { UserLink } from "./UserLink";

type Row = { id: string; orderId: string; orderNumber: string | null; sellerId: string; amountCents: number; reason: string; createdAt: string; holdsMoney: boolean; orderGone: boolean };
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/**
 * Locks placed on a seller's share when an order was refunded, disputed or held. One that no longer holds money (its order
 * is refunded, charged back or gone) can be closed here by an Owner or Admin with a recorded reason; never on their own order.
 */
export function PayoutLocksPanel() {
  const { user } = useAuth();
  const viewerId = user?.id ?? null;
  const client = useQueryClient();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ["payout-locks-open"], staleTime: 15_000, retry: false,
    queryFn: async (): Promise<Row[]> => {
      const locks = await (supabase as any).from("payout_locks").select("id,order_id,user_id,amount_cents,reason,created_at").setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK)
        .is("released_at", null).order("created_at", { ascending: true }).order("id", { ascending: true }).limit(200);
      if (locks.error) throw locks.error;
      const rows = (locks.data ?? []) as { id: string; order_id: string; user_id: string; amount_cents: number; reason: string; created_at: string }[];
      const ids = [...new Set(rows.map((l) => l.order_id))];
      const orders = ids.length ? await supabase.from("orders").select("id,order_number,payment_status,refunded_amount").setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).in("id", ids) : { data: [], error: null };
      if (orders.error) throw orders.error;
      const byId = new Map((orders.data ?? []).map((o) => [o.id, o]));
      return rows.map((l) => {
        const o = byId.get(l.order_id) ?? null;
        return { id: l.id, orderId: l.order_id, orderNumber: o?.order_number ?? null, sellerId: l.user_id, amountCents: Number(l.amount_cents), reason: l.reason, createdAt: l.created_at,
          holdsMoney: lockHoldsMoney(o), orderGone: !o };
      });
    },
  });
  async function release(row: Row) {
    const reason = (notes[row.id] ?? "").trim();
    const problem = lockReleaseProblem({ viewerId, sellerId: row.sellerId, holdsMoney: row.holdsMoney, reason });
    if (problem) { toast.error(problem); return; }
    setBusy(row.id);
    const { data, error } = await (supabase as any).rpc("staff_release_payout_lock", { _lock: row.id, _reason: reason });
    setBusy(null);
    if (error) { toast.error(error.code === "PGRST202" ? "Releasing locks is not switched on yet. Nothing was changed." : error.message || "This lock could not be released."); return; }
    toast.success(data ? "Lock released and recorded." : "This lock was already released.");
    await client.invalidateQueries({ queryKey: ["payout-locks-open"] });
  }
  const rows = list.data ?? [];
  return <section className="space-y-2" aria-label="Refund and dispute locks" data-testid="payout-locks">
    <h3 className="text-sm font-bold">Refund and dispute locks</h3>
    <p className="text-xs text-muted-foreground">A lock whose order is already refunded holds nothing and no longer lowers the seller's withdrawable amount. Releasing it closes the record; it moves no money.</p>
    {list.isPending && <p className="text-xs text-muted-foreground">Loading…</p>}
    {list.isError && <p role="alert" className="text-xs text-destructive">Locks could not be loaded. Please try again.</p>}
    {!list.isPending && !list.isError && rows.length === 0 && <p className="text-xs text-muted-foreground" data-testid="payout-locks-empty">No open locks.</p>}
    <ul className="space-y-2">{rows.map((row) => {
      const own = !!viewerId && viewerId === row.sellerId;
      return <li key={row.id} className="rounded-xl border border-border bg-card p-3 text-xs" data-testid="payout-lock">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <p className="min-w-0 truncate font-semibold">{row.orderNumber ?? "Order record no longer exists"} · <UserLink userId={row.sellerId} /></p>
          <p className="shrink-0 font-bold">${(row.amountCents / 100).toFixed(2)}</p>
        </div>
        <p className="mt-0.5 text-muted-foreground">Reason: {row.reason.replace(/_/g, " ")} · placed {when(row.createdAt)}</p>
        <p className="mt-1 font-semibold" data-testid="payout-lock-state">{row.holdsMoney ? "Still holds money for an open order. Decide its refund, dispute or hold instead." : row.orderGone ? "Holds nothing: the order record is gone." : "Holds nothing: the order is already refunded or no longer paid."}</p>
        {own && <p className="mt-1 text-muted-foreground">This is your own sale, so another authorized person must release it.</p>}
        {!row.holdsMoney && !own && <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <input value={notes[row.id] ?? ""} onChange={(e) => setNotes((n) => ({ ...n, [row.id]: e.target.value }))} maxLength={500} placeholder="Reason for releasing (saved to the record)" aria-label="Release reason"
            className="min-w-0 rounded-lg border border-border bg-background px-2 py-1.5" />
          <button type="button" disabled={busy === row.id} onClick={() => { void release(row); }} className="min-h-10 shrink-0 rounded-lg bg-primary px-3 font-semibold text-primary-foreground disabled:opacity-50">{busy === row.id ? "Saving…" : "Release lock"}</button>
        </div>}
      </li>;
    })}</ul>
  </section>;
}
