import { AlertTriangle } from "lucide-react";
import { OBS_EVIDENCE_ACK_LABEL, OBS_EVIDENCE_ALTERNATIVES, OBS_EVIDENCE_EFFECTS, OBS_EVIDENCE_SUMMARY, OBS_EVIDENCE_TITLE } from "@/lib/obsEvidenceNotice";

type NoticeProps = { id: string; acknowledged: boolean; onAcknowledge: (v: boolean) => void };

/** What a seller loses by streaming a sale show through OBS, the supported alternatives, and the required tick box. */
export function ObsEvidenceNotice({ id, acknowledged, onAcknowledge }: NoticeProps) {
  return (
    <div role="group" aria-labelledby={`${id}-title`} data-testid="obs-evidence-notice"
      className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-left text-xs leading-snug text-foreground">
      <p id={`${id}-title`} className="flex items-center gap-1.5 text-sm font-bold text-amber-700 dark:text-amber-300">
        <AlertTriangle className="h-4 w-4 shrink-0" /> {OBS_EVIDENCE_TITLE}
      </p>
      <p className="mt-1.5">{OBS_EVIDENCE_SUMMARY}</p>
      <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
        {OBS_EVIDENCE_EFFECTS.map((t) => <li key={t}>{t}</li>)}
      </ul>
      <p className="mt-2 font-semibold">To have photos and clips saved, go live from this site instead:</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        {OBS_EVIDENCE_ALTERNATIVES.map((t) => <li key={t}>{t}</li>)}
      </ul>
      <label htmlFor={id} className="mt-2.5 flex cursor-pointer items-start gap-2 rounded-lg bg-background/70 p-2 font-semibold">
        <input id={id} type="checkbox" checked={acknowledged} onChange={(e) => onAcknowledge(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-primary" />
        <span>{OBS_EVIDENCE_ACK_LABEL}</span>
      </label>
    </div>
  );
}

type GateProps = { open: boolean; acknowledged: boolean; onAcknowledge: (v: boolean) => void; onClose: () => void };

/** Host room: shown over the controls until the seller acknowledges; auctions stay blocked while it is unticked. */
export function ObsEvidenceGate({ open, acknowledged, onAcknowledge, onClose }: GateProps) {
  if (!open) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label="Before you sell with OBS" data-testid="obs-evidence-gate"
      className="fixed inset-0 z-[300] flex items-center justify-center bg-background/80 p-4 backdrop-blur-sm">
      <div className="max-h-full w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-card p-4 shadow-xl">
        <h2 className="text-base font-bold">Before you sell with OBS</h2>
        <p className="mb-3 mt-1 text-xs text-muted-foreground">You can't start an auction in this show until you tick the box below.</p>
        <ObsEvidenceNotice id="obs-evidence-ack-room" acknowledged={acknowledged} onAcknowledge={onAcknowledge} />
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" onClick={onClose} className="rounded-xl bg-muted py-2.5 text-sm font-bold text-foreground">Not now</button>
          <button type="button" onClick={onClose} disabled={!acknowledged} className="rounded-xl bg-primary py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-50">Continue with OBS</button>
        </div>
      </div>
    </div>
  );
}
