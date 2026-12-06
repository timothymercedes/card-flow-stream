import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

type Row = { id: string; staff_id: string; staff_username: string | null; staff_role: string; target_user_id: string; target_username: string | null; reason: string; created_at: string };

/** Owner-only (database policy): every staff opening of a private page, with its reason. */
export function StaffPrivateAccessLog() {
  const q = useQuery({
    queryKey: ["staff-private-access-log"],
    queryFn: async () => {
      const { data, error } = await supabase.from("staff_private_access_log").select("id,staff_id,staff_username,staff_role,target_user_id,target_username,reason,created_at").order("created_at", { ascending: false }).limit(300);
      if (error) throw new Error(error.message);
      return (data ?? []) as Row[];
    },
  });
  if (q.isPending) return <p className="text-sm text-muted-foreground">Loading access log…</p>;
  if (q.isError) return <p className="text-sm text-destructive">The access log couldn’t load.</p>;
  const rows = q.data;
  const visits = new Map<string, number>();
  for (const r of rows) visits.set(`${r.staff_id}:${r.target_user_id}`, (visits.get(`${r.staff_id}:${r.target_user_id}`) ?? 0) + 1);
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold">Private Access Log</h2>
        <Link to="/admin/owner/staff-activity" className="text-sm font-semibold text-primary hover:underline">Owner Control Center → Staff Activity & Audit History</Link>
        <p className="text-sm text-muted-foreground">Only you can see this. Every time a staff member opens a private page, their written reason is recorded here.</p>
      </div>
      {rows.length === 0 && <p className="rounded-lg border border-border p-4 text-sm text-muted-foreground">No private page visits yet.</p>}
      <ul className="space-y-2">
        {rows.map(r => (
          <li key={r.id} className="rounded-lg border border-border bg-card p-3 text-sm">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <p className="min-w-0 truncate">
                <strong>@{r.staff_username ?? r.staff_id.slice(0, 8)}</strong> <span className="text-muted-foreground">({r.staff_role})</span> opened{" "}
                {r.target_username ? <Link to="/@{$username}" params={{ username: r.target_username }} className="text-primary underline">@{r.target_username}</Link> : r.target_user_id.slice(0, 8)}
              </p>
              <span className="shrink-0 text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString()}</span>
            </div>
            <p className="mt-1 whitespace-pre-wrap">“{r.reason}”</p>
            <p className="mt-1 text-xs text-muted-foreground">Total visits by this staff member to this profile: {visits.get(`${r.staff_id}:${r.target_user_id}`)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
