import { Grid2X2, Loader2, Mic, MicOff, SplitSquareHorizontal, Square, Star } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useLiveRemote } from "@/hooks/useLiveRemote";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import type { RemoteCommand, RemoteScene, RemoteState } from "@/lib/liveRemote";

const SCENES: { id: RemoteScene; label: string; Icon: typeof Square }[] = [
  { id: "solo", label: "Solo", Icon: Square },
  { id: "split", label: "Split", Icon: SplitSquareHorizontal },
  { id: "grid", label: "Grid", Icon: Grid2X2 },
];

/** The host's second device: the cameras of the device that is broadcasting, with layout, main camera and microphone. */
export function LiveCompanionCameras({ open, onOpenChange, remote, connected, send, onTakeOver }: {
  open: boolean; onOpenChange: (open: boolean) => void; remote: RemoteState | null; connected: boolean;
  send: (command: RemoteCommand) => void; onTakeOver: () => void;
}) {
  useTxLanguage();
  const live = connected && remote;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-label={tx("Cameras on your other device")} className="z-[210] flex max-h-[85dvh] max-w-sm flex-col gap-3 overflow-hidden rounded-2xl p-4">
        <div>
          <DialogTitle className="text-sm font-extrabold">{tx("Cameras on your other device")}</DialogTitle>
          <DialogDescription className="mt-1 text-xs text-muted-foreground">{tx("Your other device is broadcasting. Changes here apply there at once; no second broadcast starts.")}</DialogDescription>
        </div>
        {!live ? (
          <div role="status" className="flex items-start gap-2 rounded-xl bg-secondary p-3 text-xs text-secondary-foreground">
            <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />
            <p>{tx("Waiting for your broadcasting device. Keep the show open there and make sure it is using the latest version of the page (reload it once if this stays).")}</p>
          </div>
        ) : (
          <div className="min-h-0 space-y-3 overflow-y-auto">
            <div>
              <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{tx("Layout")}</p>
              <div className="grid grid-cols-3 gap-2">
                {SCENES.map(({ id, label, Icon }) => (
                  <button key={id} type="button" aria-pressed={remote.scene === id} onClick={() => send({ kind: "scene", scene: id })}
                    className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-xs font-bold ${remote.scene === id ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"}`}>
                    <Icon className="h-4 w-4" />{tx(label)}
                  </button>
                ))}
              </div>
              {remote.scene === "freeform" && <p className="mt-1 text-[11px] text-muted-foreground">{tx("Your other device is using a custom arrangement. Picking a layout here replaces it.")}</p>}
            </div>
            <div>
              <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{tx("Cameras")} ({remote.cameras.length})</p>
              {remote.cameras.length === 0 ? <p className="rounded-xl bg-secondary p-3 text-xs text-secondary-foreground">{tx("No camera is on in your show yet. Start one on your broadcasting device.")}</p> : (
                <ul className="space-y-2">
                  {remote.cameras.map((camera) => (
                    <li key={camera.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl bg-secondary p-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-secondary-foreground">{camera.name}</p>
                        <p className={`text-[11px] font-semibold ${camera.state === "live" ? "text-emerald-500" : "text-amber-500"}`}>{tx(camera.stateLabel || "Unknown")}</p>
                      </div>
                      <button type="button" aria-pressed={camera.main} disabled={camera.main} onClick={() => send({ kind: "main", key: camera.key })}
                        className={`flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-3 text-xs font-bold ${camera.main ? "bg-primary text-primary-foreground" : "bg-background text-foreground"}`}>
                        <Star className="h-3.5 w-3.5" />{camera.main ? tx("Main camera") : tx("Make main")}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <button type="button" disabled={!remote.micAvailable} aria-pressed={!remote.micMuted} onClick={() => send({ kind: "mic", muted: !remote.micMuted })}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-secondary text-xs font-bold text-secondary-foreground disabled:opacity-50">
              {remote.micMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}{remote.micMuted ? tx("Unmute microphone") : tx("Mute microphone")}
            </button>
            <p className="text-[11px] text-muted-foreground">{tx("Adding, replacing or removing a camera is done on the device the camera is connected to.")}</p>
          </div>
        )}
        <button type="button" onClick={() => { onOpenChange(false); onTakeOver(); }} className="min-h-11 rounded-lg border border-border px-3 text-xs font-bold text-foreground">{tx("Broadcast from this device instead")}</button>
      </DialogContent>
    </Dialog>
  );
}

/** Keeps the two host devices linked for the show; on the companion device it also shows the camera panel. */
export function LiveRemoteBridge({ streamId, secret, role, state, onCommand, open, onOpenChange, onTakeOver }: {
  streamId: string; secret: string | null; role: "broadcaster" | "companion"; state: RemoteState | null; onCommand: (command: RemoteCommand) => void;
  open: boolean; onOpenChange: (open: boolean) => void; onTakeOver: () => void;
}) {
  const link = useLiveRemote({ streamId, secret, role, state, onCommand });
  if (role !== "companion") return null;
  return <LiveCompanionCameras open={open} onOpenChange={onOpenChange} remote={link.remote} connected={link.connected} send={link.send} onTakeOver={onTakeOver} />;
}
