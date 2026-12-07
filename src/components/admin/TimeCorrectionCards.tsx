import { useState } from "react";
import { toast } from "sonner";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UserAvatar } from "@/components/UserAvatar";
import { correctionDelta, easternDateTime, easternTime, personHandle, personLabel, type Correction } from "@/lib/staffTimesheet";

/** The label for whoever a record belongs to: their name or @username, never a full account id. */
export const staffName = (r: { username?: string | null; name?: string | null; staff_id: string }) => personLabel({ id: r.staff_id, username: r.username ?? null, name: r.name ?? null });
type DecideFn = (input: { data: { id: string; approve: boolean; note: string } }) => Promise<{ ok: boolean; error: string | null }>;

function Times({ c }: { c: Correction }) {
  return <>
    {c.original_clock_in && <p className="text-xs text-muted-foreground">First recorded (kept): {easternDateTime(c.original_clock_in)} – {c.original_clock_out ? easternTime(c.original_clock_out) : ""} ET</p>}
    <p className="text-xs">Requested: <strong>{easternDateTime(c.requested_clock_in)} – {easternTime(c.requested_clock_out)} ET</strong></p>
    <p className="text-xs text-muted-foreground">Reason: {c.reason}</p>
    <p className="text-xs text-muted-foreground">Asked {easternDateTime(c.created_at)} ET</p>
  </>;
}
function Who({ c }: { c: Correction }) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5">
      <UserAvatar username={c.username ?? null} avatarUrl={c.avatar_url ?? null} size="md" noLink className="shrink-0" />
      <div className="min-w-0"><p className="truncate text-sm font-bold">{staffName(c)}</p><p className="truncate text-xs text-muted-foreground">{c.name?.trim() ? `${personHandle({ id: c.staff_id, username: c.username ?? null })} · ` : ""}{c.shift_id ? "Correction request" : "Shift that was not clocked"}</p></div>
      <span className="shrink-0 text-sm font-black tabular-nums text-primary" title={c.shift_id ? "Change in shift length" : "Length of the shift asked for"}>{correctionDelta(c)}</span>
    </div>
  );
}

/** A waiting correction with Approve / Reject. `blocked` replaces the buttons when the viewer may not decide it (their own request). */
export function CorrectionDecision({ c, decide, onDone, blocked }: { c: Correction; decide: DecideFn; onDone: () => void; blocked?: string }) {
  const [note, setNote] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const go = async (approve: boolean) => {
    if (!approve && note.trim().length < 5) { setError("Say why the correction is rejected."); return; }
    setBusy(true); setError(null);
    try {
      const res = await decide({ data: { id: c.id, approve, note: note.trim() } });
      if (res.ok) { toast.success(approve ? "Correction approved. The times first recorded are kept in the record." : "Correction rejected. The person who asked is told why."); onDone(); }
      else setError(res.error ?? "The decision could not be saved.");
    } catch { setError("The decision could not be saved. Nothing was changed."); } finally { setBusy(false); }
  };
  return (
    <li data-testid="pending-correction" className="space-y-2 py-3 text-sm">
      <Who c={c} />
      <Times c={c} />
      {blocked ? <p role="status" className="rounded-lg bg-muted p-2 text-xs font-semibold">{blocked}</p> : <>
        <Input aria-label={`Note for ${staffName(c)}`} placeholder="Note (required to reject)" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className="min-h-11" />
        {error && <p role="alert" className="text-xs font-semibold text-destructive">{error}</p>}
        <div className="flex flex-wrap gap-2"><Button className="min-h-11" disabled={busy} onClick={() => void go(true)}><Check className="h-4 w-4" />Approve</Button><Button variant="outline" className="min-h-11 border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={busy} onClick={() => void go(false)}><X className="h-4 w-4" />Reject</Button></div>
      </>}
    </li>
  );
}

const STATUS = { pending: ["Pending", "bg-warning/15 text-warning ring-warning/40"], approved: ["Approved", "bg-primary/15 text-primary ring-primary/40"], rejected: ["Rejected", "bg-destructive/15 text-destructive ring-destructive/40"] } as const;
/** A decided (or still waiting) correction as a permanent history line. `decider` says who decides or decided it. */
export function CorrectionHistoryRow({ c, showName = true, decider }: { c: Correction; showName?: boolean; decider?: string }) {
  const [label, cls] = STATUS[c.status];
  return (
    <li data-testid="correction-row" className="space-y-0.5 py-3 text-sm">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ring-1 ${cls}`}>{label}</span>{showName && <span className="font-bold">{staffName(c)}</span>}<span className="font-bold tabular-nums text-primary">{correctionDelta(c)}</span></p>
      <Times c={c} />
      {c.status === "pending" ? decider && <p className="text-xs text-muted-foreground">Waiting for {decider}.</p>
        : <p className="text-xs">{label} {c.decided_at ? `${easternDateTime(c.decided_at)} ET` : ""}{decider ? ` by ${decider}` : ""}{c.decision_note ? ` · Note: ${c.decision_note}` : ""}</p>}
    </li>
  );
}
