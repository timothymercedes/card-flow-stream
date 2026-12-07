import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { easternDateTime, easternTime, type Correction } from "@/lib/staffTimesheet";

export const staffName = (r: { username?: string | null; staff_id: string }) => `@${r.username ?? r.staff_id.slice(0, 8)}`;
type DecideFn = (input: { data: { id: string; approve: boolean; note: string } }) => Promise<{ ok: boolean; error: string | null }>;

function Times({ c }: { c: Correction }) {
  return <>
    {c.original_clock_in && <p className="text-xs text-muted-foreground">First recorded (kept): {easternDateTime(c.original_clock_in)} – {c.original_clock_out ? easternTime(c.original_clock_out) : ""} ET</p>}
    <p className="text-xs">Requested: <strong>{easternDateTime(c.requested_clock_in)} – {easternTime(c.requested_clock_out)} ET</strong></p>
    <p className="text-xs text-muted-foreground">Reason: {c.reason} · asked {easternDateTime(c.created_at)} ET</p>
  </>;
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
      <p className="font-bold">{staffName(c)} {c.shift_id ? "asks to change a shift" : "asks to add a shift that was not clocked"}</p>
      <Times c={c} />
      {blocked ? <p role="status" className="rounded-lg bg-muted p-2 text-xs font-semibold">{blocked}</p> : <>
        <Input aria-label={`Note for ${staffName(c)}`} placeholder="Note (required to reject)" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className="min-h-11" />
        {error && <p role="alert" className="text-xs font-semibold text-destructive">{error}</p>}
        <div className="flex gap-2"><Button className="min-h-11" disabled={busy} onClick={() => void go(true)}>Approve</Button><Button variant="outline" className="min-h-11" disabled={busy} onClick={() => void go(false)}>Reject</Button></div>
      </>}
    </li>
  );
}

/** A decided (or still waiting) correction as a permanent history line. */
export function CorrectionHistoryRow({ c, showName = true }: { c: Correction; showName?: boolean }) {
  const label = c.status === "pending" ? "Pending" : c.status === "approved" ? "Approved" : "Rejected";
  return (
    <li data-testid="correction-row" className="space-y-0.5 py-2 text-sm">
      <p><span className={`font-bold ${c.status === "rejected" ? "text-destructive" : c.status === "approved" ? "text-primary" : ""}`}>{label}</span>{showName ? ` · ${staffName(c)}` : ""}{c.decided_at ? ` · decided ${easternDateTime(c.decided_at)} ET` : ""}</p>
      <Times c={c} />
      {c.decision_note && <p className="text-xs">Decision note: {c.decision_note}</p>}
    </li>
  );
}
