import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { KeyRound } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getStaffCodeOverview, ownerResetStaffCode } from "@/lib/staffCode.functions";
import { lockWait, type StaffCodeOverviewRow } from "@/lib/staffCode";

const state = (r: StaffCodeOverviewRow) => r.locked_until ? `Paused for ${lockWait(r.locked_until)} after wrong tries` : r.has_code ? "Code set" : r.was_reset ? "Reset, waiting for a new code" : "No code yet";

/** Owner only: who has a personal code, and a reset that cancels one without ever revealing or choosing it. */
export function StaffCodeOwnerPanel() {
  const { user } = useAuth();
  const load = useServerFn(getStaffCodeOverview), reset = useServerFn(ownerResetStaffCode);
  const q = useQuery({ queryKey: ["staff-code-overview", user?.id], enabled: !!user, queryFn: () => load(), staleTime: 0, gcTime: 0, retry: false });
  const [target, setTarget] = useState<StaffCodeOverviewRow | null>(null);
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false);
  const confirm = async () => {
    if (!target || reason.trim().length < 5) return;
    setBusy(true);
    try {
      const res = await reset({ data: { userId: target.user_id, reason: reason.trim() } });
      if (res.ok) { toast.success("Code reset. Their old code no longer works and they have been told."); setTarget(null); setReason(""); await q.refetch(); }
      else toast.error(res.error ?? "The reset could not be completed. Nothing was changed.");
    } catch { toast.error("The reset could not be completed. Nothing was changed."); } finally { setBusy(false); }
  };
  return (
    <section data-testid="staff-code-owner" className="rounded-xl border bg-card p-4">
      <h2 className="flex items-center gap-2 font-bold"><KeyRound className="h-5 w-5 text-primary" />Personal authorization codes</h2>
      {q.isPending ? <p role="status" className="mt-2 text-sm text-muted-foreground">Loading…</p>
        : q.isError ? <p role="alert" className="mt-2 text-sm text-destructive">This list could not be loaded.</p>
        : !q.data.installed ? <p className="mt-2 text-sm text-muted-foreground">Personal codes are not switched on yet. They need new database records that are waiting for your approval. Until then the staff area opens with sign-in and the authenticator app, as it does today.</p>
        : q.data.error ? <p role="alert" className="mt-2 text-sm text-destructive">{q.data.error}.</p>
        : <>
          <p className="mt-1 text-sm text-muted-foreground">You can see who has set a code and cancel one. You can never see or choose anyone's code.</p>
          <ul className="mt-3 divide-y divide-border">
            {q.data.rows.map((r) => (
              <li key={r.user_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2">
                <div className="min-w-0"><p className="truncate text-sm font-bold">@{r.username ?? r.user_id.slice(0, 8)} <span className="font-semibold capitalize text-muted-foreground">· {r.staff_role}</span></p><p className="text-xs text-muted-foreground">{state(r)}</p></div>
                {r.user_id === user?.id ? <span className="text-xs text-muted-foreground">You</span> : <Button variant="outline" className="min-h-11" onClick={() => { setTarget(r); setReason(""); }}>Reset code</Button>}
              </li>
            ))}
          </ul>
          {target && (
            <div role="dialog" aria-label={`Reset code for @${target.username ?? "staff member"}`} className="mt-3 space-y-2 rounded-lg bg-muted p-3">
              <p className="text-sm font-semibold">Reset the code for @{target.username ?? target.user_id.slice(0, 8)}?</p>
              <p className="text-xs text-muted-foreground">Their current code stops working at once on every device. They set a new one themselves. This is recorded.</p>
              <Input aria-label="Reason for the reset" placeholder="Reason (required)" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
              <div className="flex gap-2"><Button className="min-h-11" disabled={busy || reason.trim().length < 5} onClick={() => void confirm()}>Reset code</Button><Button variant="ghost" className="min-h-11" onClick={() => setTarget(null)}>Cancel</Button></div>
            </div>
          )}
        </>}
    </section>
  );
}
