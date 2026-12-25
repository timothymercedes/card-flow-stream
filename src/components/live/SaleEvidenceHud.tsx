import { useState } from "react";
import { Camera, CheckCircle2, AlertTriangle, Loader2, Mic, Settings2, X } from "lucide-react";
import { SOURCE_LABEL, type PhotoSource } from "@/lib/saleEvidence";
import { OBS_EVIDENCE_SHORT } from "@/lib/obsEvidenceNotice";
import type { EvidenceHud } from "@/hooks/useSaleEvidenceCapture";

type Props = {
  hud: EvidenceHud; phrase: string; voiceOn: boolean; voiceSupported: boolean; recording: boolean;
  onShoot: () => void; onSavePhrase: (raw: string) => Promise<string | null>; onVoiceToggle: (on: boolean) => void;
  /** OBS or another outside encoder: nothing can be captured here, so the camera button is replaced by a warning. */
  externalEncoder?: boolean; onExplain?: () => void;
  /** The space taken by the chat column and the controls, so this stays inside the video's own box. */
  inset?: { right: number; bottom: number };
  compact?: boolean;
};

function Mark({ step, label }: { step: "working" | "verified" | "failed"; label: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      {step === "working" ? <Loader2 className="h-3 w-3 animate-spin" /> : step === "verified" ? <CheckCircle2 className="h-3 w-3 text-emerald-400" /> : <AlertTriangle className="h-3 w-3 text-amber-400" />}
      {label} {step === "working" ? "checking…" : step === "verified" ? "verified" : "not saved"}
    </span>
  );
}

/** Host-only: camera button for the item photo, what is ready for the current item, and the last sale's verification result. */
export function SaleEvidenceHud({ hud, phrase, voiceOn, voiceSupported, recording, onShoot, onSavePhrase, onVoiceToggle, externalEncoder, onExplain, inset, compact = false }: Props) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(false);
  const right = (inset?.right ?? 0) + 12;
  const [draft, setDraft] = useState(phrase);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const ready: PhotoSource | null = hud.ready;

  async function save() {
    setSaving(true); setError(null);
    const err = await onSavePhrase(draft);
    setSaving(false);
    if (err) setError(err); else setOpen(false);
  }

  if (externalEncoder) {
    // A small chip in the corner of the video; the full notice opens on request and closes again, so it never
    // sits on the auction controls. The acknowledgement before selling is a separate, required step.
    return (
      <div className="pointer-events-none fixed z-40 flex flex-col items-end gap-2" style={{ right, top: 108 }} data-testid="sale-evidence-hud">
        {note ? (
          <div className="pointer-events-auto max-w-[15rem] rounded-xl bg-background/95 px-2.5 py-2 text-[10px] font-semibold leading-snug text-foreground shadow-lg ring-1 ring-amber-500/50 backdrop-blur">
            <p role="status" className="flex items-start gap-1 text-amber-400"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {OBS_EVIDENCE_SHORT}</p>
            {hud.last && (
              <p className="mt-1 flex flex-col gap-0.5 border-t border-border/60 pt-1" role="status">
                <span className="text-muted-foreground">Last sale</span>
                <Mark step={hud.last.photo} label="Photo" />
                <Mark step={hud.last.video} label="Clip" />
              </p>
            )}
            <p className="mt-1 flex items-center justify-between gap-2">
              {onExplain && <button type="button" onClick={onExplain} className="text-primary underline-offset-2 hover:underline">What this means</button>}
              <button type="button" onClick={() => setNote(false)} className="rounded-full bg-muted px-2 py-0.5 font-bold">Close</button>
            </p>
          </div>
        ) : (
          <button type="button" onClick={() => setNote(true)} aria-expanded={false} aria-label="OBS notice: item photos and sale clips are not saved" className="pointer-events-auto flex min-h-8 items-center gap-1 rounded-full bg-background/90 px-2.5 text-[10px] font-bold text-amber-400 shadow ring-1 ring-amber-500/50 backdrop-blur">
            <AlertTriangle className="h-3 w-3" /> OBS notice
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={`pointer-events-none fixed z-40 flex ${compact ? "" : "-translate-y-1/2"} flex-col items-end gap-2`} style={compact ? { right, top: 120 } : { right, top: `calc((100dvh - ${inset?.bottom ?? 0}px) / 2)` }} data-testid="sale-evidence-hud">
      <button type="button" onClick={onShoot} aria-label="Take item photo"
        className={`pointer-events-auto relative flex ${compact ? "h-11 w-11" : "h-14 w-14"} items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg ring-2 ring-background active:scale-95`}>
        <Camera className="h-6 w-6" />
        {ready && <span className="absolute -right-0.5 -top-0.5 h-3.5 w-3.5 rounded-full bg-emerald-400 ring-2 ring-background" />}
      </button>
      <button type="button" onClick={() => { setNote((v) => !v); setOpen(false); }} aria-expanded={note} aria-label="Item photo details" className="pointer-events-auto min-h-11 rounded-full bg-background/90 px-2 text-[10px] font-bold text-foreground">{ready ? "Photo ready" : "Photo info"}</button>
      {note && <div className="pointer-events-auto max-w-[15rem] rounded-xl bg-background/90 px-2.5 py-2 text-[10px] font-semibold leading-snug text-foreground shadow-lg ring-1 ring-border/60 backdrop-blur">
        <button type="button" onClick={() => { setNote(false); setOpen(false); }} aria-label="Close item photo details" className="float-right ml-2 flex h-8 w-8 items-center justify-center rounded-full bg-muted"><X className="h-4 w-4" /></button>
        <p role="status">{ready ? `Item photo ready · ${SOURCE_LABEL[ready]}` : "No item photo yet"}</p>
        <p className="mt-0.5 text-muted-foreground">
          <span className="hidden md:inline">Press F8 · </span>{voiceOn && voiceSupported ? <>say “{phrase}” · </> : null}tap the camera
        </p>
        {hud.last && (
          <p className="mt-1 flex flex-col gap-0.5 border-t border-border/60 pt-1" role="status">
            <span className="text-muted-foreground">Last sale</span>
            <Mark step={hud.last.photo} label="Photo" />
            <Mark step={hud.last.video} label="Clip" />
            {hud.last.note && <span className="text-amber-400">{hud.last.note}</span>}
          </p>
        )}
        {!recording && <p className="mt-1 text-amber-400">Sale clips are off: the camera feed can't be recorded right now.</p>}
        <button type="button" onClick={() => { setDraft(phrase); setError(null); setOpen((v) => !v); }} className="mt-1 inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline">
          <Settings2 className="h-3 w-3" /> Voice phrase
        </button>
      </div>}
      {open && (
        <div className="pointer-events-auto w-64 rounded-xl bg-card p-3 text-xs shadow-xl ring-1 ring-border">
          <div className="flex items-center justify-between">
            <p className="font-bold">Photo voice phrase</p>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close"><X className="h-4 w-4" /></button>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">Active now: <strong className="text-foreground">“{phrase}”</strong>. You can change it during the show; your stream keeps running.</p>
          <label className="mt-2 block text-[11px] font-semibold" htmlFor="capture-phrase">New phrase</label>
          <input id="capture-phrase" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={40} className="mt-1 w-full rounded-lg bg-input px-2 py-1.5 text-xs outline-hidden" />
          {error && <p className="mt-1 text-[11px] text-destructive" role="alert">{error}</p>}
          <button type="button" onClick={save} disabled={saving} className="mt-2 w-full rounded-lg bg-primary py-1.5 text-xs font-bold text-primary-foreground disabled:opacity-60">{saving ? "Saving…" : "Save phrase"}</button>
          <label className="mt-2 flex items-center gap-2 text-[11px]">
            <input type="checkbox" checked={voiceOn} onChange={(e) => onVoiceToggle(e.target.checked)} /> <Mic className="h-3 w-3" /> Take photos by voice
          </label>
          {!voiceSupported && <p className="mt-1 text-[11px] text-amber-400">This browser can't listen for voice phrases. Use F8 or the camera button.</p>}
        </div>
      )}
    </div>
  );
}
