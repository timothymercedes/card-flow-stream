import { PagedRecords } from '@/components/admin/ManagementKit';
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Row = { seller_id: string; username: string | null; trusted_active: boolean; trusted_eligible: boolean; admin_state: string; admin_note: string | null; metrics: Record<string, number | boolean>; evaluated_at: string };
type Audit = { id: string; seller_id: string; action: string; note: string | null; created_at: string };

export function SellerBadgesAdmin({ initialSeller }: { initialSeller?: string } = {}) {
  const qc = useQueryClient();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState(initialSeller ?? "");
  const list = useQuery({
    queryKey: ["admin-seller-badges"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_list_seller_badges");
      if (error) throw error;
      return (data ?? []) as unknown as Row[];
    },
  });
  const audit = useQuery({
    queryKey: ["admin-seller-badge-audit"],
    queryFn: async () => {
      const { data, error } = await supabase.from("seller_badge_audit").select("id,seller_id,action,note,created_at").order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return (data ?? []) as Audit[];
    },
  });
  const act = useMutation({
    mutationFn: async (v: { seller: string; action: "suspend" | "revoke" | "reinstate" }) => {
      const { error } = await supabase.rpc("admin_set_seller_badge", { _seller: v.seller, _action: v.action, _note: notes[v.seller] ?? "" });
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      toast.success("Badge updated and logged");
      setNotes((n) => ({ ...n, [v.seller]: "" }));
      void qc.invalidateQueries({ queryKey: ["admin-seller-badges"] });
      void qc.invalidateQueries({ queryKey: ["admin-seller-badge-audit"] });
      void qc.invalidateQueries({ queryKey: ["profile-badges", v.seller] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const names = new Map((list.data ?? []).map((r) => [r.seller_id, r.username]));
  const rows = (list.data ?? []).filter((r) => !filter || (r.username ?? "").toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold">Seller Badges</h2>
        <p className="text-sm text-muted-foreground">Trusted Seller is calculated automatically (25+ delivered, 95%+ fulfillment, ≤3% seller cancellations, no open disputes, good standing) and rechecked daily. Every action needs a note and is logged.</p>
      </div>
      <Input placeholder="Search seller username" value={filter} onChange={(e) => setFilter(e.target.value)} className="max-w-xs" />
      {list.isError && <p role="alert" className="text-sm text-destructive">Couldn't load sellers.</p>}
      <div className="space-y-2">
        <PagedRecords rows={rows} as="div" label="sellers">{(page) => page.map((r) => (
          <div key={r.seller_id} className="rounded-lg border p-3 text-sm">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
              <p className="truncate font-semibold">@{r.username ?? r.seller_id.slice(0, 8)}</p>
              <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${r.trusted_active ? "bg-yellow-400/20 text-yellow-700 dark:text-yellow-300" : r.admin_state !== "none" ? "bg-destructive/15 text-destructive" : "bg-muted text-muted-foreground"}`}>
                {r.trusted_active ? "Trusted" : r.admin_state !== "none" ? r.admin_state : r.trusted_eligible ? "Eligible" : "Not eligible"}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {String(r.metrics["delivered"] ?? 0)} delivered · {String(r.metrics["fulfillment_rate"] ?? 0)}% fulfillment · {String(r.metrics["cancellation_rate"] ?? 0)}% cancellations · {String(r.metrics["open_disputes"] ?? 0)} open disputes{r.metrics["suspended"] ? " · suspended account" : ""}
            </p>
            {r.admin_note && <p className="mt-1 text-xs">Staff note: {r.admin_note}</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              <Input className="h-8 min-w-0 flex-1" placeholder="Required note" value={notes[r.seller_id] ?? ""} onChange={(e) => setNotes((n) => ({ ...n, [r.seller_id]: e.target.value }))} />
              {r.admin_state === "none" ? <>
                <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ seller: r.seller_id, action: "suspend" })}>Suspend</Button>
                <Button size="sm" variant="destructive" disabled={act.isPending} onClick={() => act.mutate({ seller: r.seller_id, action: "revoke" })}>Revoke</Button>
              </> : <Button size="sm" disabled={act.isPending} onClick={() => act.mutate({ seller: r.seller_id, action: "reinstate" })}>Reinstate</Button>}
            </div>
          </div>
        ))}</PagedRecords>
        {list.isSuccess && rows.length === 0 && <p className="text-sm text-muted-foreground">No sellers found.</p>}
      </div>
      <div>
        <h3 className="font-semibold">Badge history</h3>
        <ul className="mt-2 space-y-1 text-xs">
          <PagedRecords rows={(audit.data ?? [])} as="li" label="changes">{(page) => page.map((a) => (
            <li key={a.id}>{new Date(a.created_at).toLocaleString()} · @{names.get(a.seller_id) ?? a.seller_id.slice(0, 8)} · {a.action.replace(/_/g, " ")}{a.note ? ` — ${a.note}` : ""}</li>
          ))}</PagedRecords>
        </ul>
      </div>
    </div>
  );
}
