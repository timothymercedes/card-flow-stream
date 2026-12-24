// The seller's Camera Manager: every camera of the show with its device, its state and what can be done about it.
// One camera failing never stops the others, the sound, the chat or the auction controls.
import { useState } from "react";
import { Camera, Plus, RefreshCw, Repeat, Trash2, Loader2 } from "lucide-react";
import type { CameraRow } from "@/lib/liveCameraManager";
import { tx } from "@/lib/phase2Text";

const DOT: Record<CameraRow["state"], string> = { live: "bg-emerald-500", reconnecting: "bg-amber-400 animate-pulse", paused: "bg-sky-400", disconnected: "bg-destructive", hidden: "bg-muted-foreground", no_picture: "bg-amber-400" };

export function CameraManager(props: {
  rows: CameraRow[];
  /** Cameras on this device that are not in the show yet. */
  spare: { deviceId: string; label: string }[];
  error: string | null;
  /** What the browser itself reported for that failure (error, permission, devices offered). */
  errorDetail?: string | null;
  /** The camera is on but there is no sound, and why. */
  micNote?: string | null;
  allDown: boolean;
  /** How many cameras this device offers to the browser right now; 0 means the browser sees none at all. */
  detected?: number;
  onReconnect: (id: string) => Promise<boolean>;
  onReplace: (id: string, deviceId: string) => Promise<boolean>;
  onRemove: (id: string) => void;
  onAdd: (deviceId?: string) => Promise<unknown>;
  onDismissError: () => void;
  /** Why cameras cannot be managed here (Companion Mode, outside encoder), in the seller's words. */
  unavailable?: string | null;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [replacing, setReplacing] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const run = async (key: string, work: () => Promise<unknown>) => { setBusy(key); try { await work(); } finally { setBusy(null); } };

  if (props.unavailable) return <p data-testid="camera-manager" className="mb-2 rounded-lg bg-muted/60 p-2 text-[11px] text-muted-foreground">{props.unavailable}</p>;
  return (
    <section data-testid="camera-manager" aria-label={tx("Camera Manager")} className="mb-2 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-extrabold uppercase tracking-wide text-muted-foreground">{tx("Camera Manager")}</h3>
        <button type="button" disabled={busy !== null} onClick={() => run("add", () => props.onAdd(props.spare[0]?.deviceId))} className="flex min-h-8 items-center gap-1 rounded-full bg-primary px-3 text-[11px] font-bold text-primary-foreground disabled:opacity-60">
          {busy === "add" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} {tx("Add camera")}
        </button>
      </div>
      {props.allDown && <p role="alert" className="rounded-lg border border-destructive/50 bg-destructive/10 p-2 text-[11px] font-semibold">{tx("No camera is reaching your buyers. New bids are paused until a camera is back; earlier bids and orders are safe.")}</p>}
      {props.micNote && <p role="alert" data-testid="mic-note" className="rounded-lg border border-amber-400/50 bg-amber-400/10 p-2 text-[11px]">{props.micNote}</p>}
      {props.error && (
        <div role="alert" className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 rounded-lg border border-amber-400/50 bg-amber-400/10 p-2 text-[11px]">
          <div className="min-w-0"><p>{props.error}</p>{props.errorDetail && <p data-testid="camera-error-detail" className="mt-1 break-words text-[10px] text-muted-foreground">{tx("Details from your browser")}: {props.errorDetail}</p>}</div>
          <button type="button" onClick={props.onDismissError} className="rounded-full px-2 font-bold hover:bg-muted">{tx("OK")}</button>
        </div>
      )}
      {props.rows.length === 0 && (props.detected === 0
        ? <p data-testid="no-camera-detected" className="rounded-lg border border-amber-400/50 bg-amber-400/10 p-2 text-[11px]">{tx("This device is not showing any camera to the browser. Check that the camera is plugged in and switched on and that its privacy cover is open, then tap Add camera. It appears here by itself when the device finds it.")}</p>
        : <p className="rounded-lg bg-muted/60 p-2 text-[11px] text-muted-foreground">{tx("No camera in the show yet. Tap Add camera.")}</p>)}
      <ul className="space-y-1.5">
        {props.rows.map((row) => (
          <li key={row.id} className="rounded-lg border border-border/70 bg-background/60 p-2">
            <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
              <Camera className="h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <p className="truncate text-xs font-bold">{row.name}</p>
                <p className="truncate text-[10px] text-muted-foreground">{row.device}</p>
              </div>
              <span className="flex shrink-0 items-center gap-1 text-[10px] font-bold"><span className={`h-2 w-2 rounded-full ${DOT[row.state]}`} />{tx(row.stateLabel)}</span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {row.canReconnect && (
                <button type="button" disabled={busy !== null} onClick={() => run(`re-${row.id}`, () => props.onReconnect(row.id))} className="flex min-h-8 items-center gap-1 rounded-full bg-emerald-600 px-2.5 text-[11px] font-bold text-white disabled:opacity-60">
                  {busy === `re-${row.id}` ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} {tx("Reconnect")}
                </button>
              )}
              {row.canReplace && (
                <button type="button" disabled={busy !== null || props.spare.length === 0} title={props.spare.length === 0 ? tx("No other camera is connected to this device") : undefined} onClick={() => setReplacing(replacing === row.id ? null : row.id)} aria-expanded={replacing === row.id} className="flex min-h-8 items-center gap-1 rounded-full bg-muted px-2.5 text-[11px] font-bold disabled:opacity-50">
                  <Repeat className="h-3 w-3" /> {tx("Replace")}
                </button>
              )}
              {row.canRemove && (confirmRemove === row.id ? (
                <>
                  <button type="button" onClick={() => { props.onRemove(row.id); setConfirmRemove(null); }} className="min-h-8 rounded-full bg-destructive px-2.5 text-[11px] font-bold text-destructive-foreground">{tx("Remove now")}</button>
                  <button type="button" onClick={() => setConfirmRemove(null)} className="min-h-8 rounded-full bg-muted px-2.5 text-[11px] font-bold">{tx("Keep")}</button>
                </>
              ) : (
                <button type="button" onClick={() => setConfirmRemove(row.id)} className="flex min-h-8 items-center gap-1 rounded-full bg-muted px-2.5 text-[11px] font-bold text-destructive">
                  <Trash2 className="h-3 w-3" /> {tx("Remove")}
                </button>
              ))}
            </div>
            {replacing === row.id && (
              <div className="mt-1.5 space-y-1">
                <p className="text-[10px] text-muted-foreground">{tx("Pick the camera to use instead. The name, position and size stay, and the show keeps running.")}</p>
                {props.spare.map((d, i) => (
                  <button key={d.deviceId} type="button" disabled={busy !== null} onClick={() => run(`rp-${row.id}`, async () => { if (await props.onReplace(row.id, d.deviceId)) setReplacing(null); })} className="block w-full truncate rounded-md bg-muted px-2 py-1.5 text-left text-[11px] font-semibold hover:bg-muted/70 disabled:opacity-60">
                    {d.label || tx('Camera {{n}}', { n: i + 1 })}
                  </button>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
