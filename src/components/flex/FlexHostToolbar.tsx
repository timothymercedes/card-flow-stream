import { useEffect, useState } from 'react';
import { Camera, Mic, MicOff, MoreHorizontal, Music2, Settings, Sparkles, Square, Users2, Maximize2 } from 'lucide-react';
import { FLEX_SOUNDS, fireFlexSound } from '@/components/FlexLoungeTools';
import { tx } from '@/lib/phase2Text';

type Panel = 'sound' | 'more' | null;

/**
 * The Flex Live host's one compact toolbar: microphone, cameras, guests, Soundboard and more tools. Its panels
 * open inside the toolbar's own area (each scrolls by itself), so nothing floats over the camera panel or chat.
 * End Flex sits apart at the far side and only opens the confirmation; it never ends the broadcast by itself.
 */
export function FlexHostToolbar({ micMuted, micAvailable, onToggleMic, camerasOpen, onCameras, onGuests, onVault, onSettings, immersive, onImmersive, onEnd, ending, soundRequest = 0 }: {
  micMuted: boolean; micAvailable: boolean; onToggleMic: () => void;
  camerasOpen: boolean; onCameras: () => void; onGuests: () => void; onVault: () => void; onSettings: () => void;
  immersive: boolean; onImmersive: () => void; onEnd: () => void; ending: boolean;
  soundRequest?: number;
}) {
  const [panel, setPanel] = useState<Panel>(null);
  useEffect(() => { if (soundRequest > 0) setPanel('sound'); }, [soundRequest]);
  const tool = 'flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-bold ring-1 ring-white/15 active:scale-95';
  const idle = 'bg-white/10 text-white', on = 'bg-primary text-primary-foreground';
  return <div data-testid="flex-host-toolbar" className="space-y-2">
    {panel === 'sound' && <section aria-label={tx("Soundboard")} className="max-h-40 overflow-y-auto overscroll-contain rounded-2xl bg-black/80 p-2 ring-1 ring-white/15">
      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
        {FLEX_SOUNDS.map((s) => <button key={s.key} type="button" onClick={() => fireFlexSound(s.key)} className="flex min-h-11 flex-col items-center justify-center rounded-xl bg-white/10 px-1 py-1.5 text-[10px] font-bold text-white active:scale-95"><span className="text-xl" aria-hidden>{s.emoji}</span>{tx(s.label)}</button>)}
      </div>
    </section>}
    {panel === 'more' && <section aria-label={tx("More tools")} className="max-h-40 overflow-y-auto overscroll-contain rounded-2xl bg-black/80 p-2 ring-1 ring-white/15">
      <div className="grid grid-cols-3 gap-1.5">
        <button type="button" onClick={() => { setPanel(null); onVault(); }} className={`${tool} ${idle}`}><Sparkles className="h-4 w-4" />{tx("Flex from Vault")}</button>
        <button type="button" onClick={() => { setPanel(null); onSettings(); }} className={`${tool} ${idle}`}><Settings className="h-4 w-4" />{tx("Flex settings")}</button>
        <button type="button" onClick={() => { setPanel(null); onImmersive(); }} aria-pressed={immersive} className={`${tool} ${immersive ? on : idle}`}><Maximize2 className="h-4 w-4" />{immersive ? tx("Show panels") : tx("Full screen")}</button>
      </div>
    </section>}
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      <div role="toolbar" aria-label={tx("Flex Live tools")} className="grid min-w-0 grid-cols-5 gap-1">
        <button type="button" onClick={onToggleMic} disabled={!micAvailable} aria-pressed={!micMuted} className={`${tool} ${micMuted ? 'bg-destructive text-destructive-foreground' : idle} disabled:opacity-50`}>{micMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}{micMuted ? tx("Muted") : tx("Mic")}</button>
        <button type="button" onClick={onCameras} aria-pressed={camerasOpen} className={`${tool} ${camerasOpen ? on : idle}`}><Camera className="h-4 w-4" />{tx("Cameras")}</button>
        <button type="button" onClick={onGuests} className={`${tool} ${idle}`}><Users2 className="h-4 w-4" />{tx("Guests")}</button>
        <button type="button" onClick={() => setPanel((p) => (p === 'sound' ? null : 'sound'))} aria-expanded={panel === 'sound'} className={`${tool} ${panel === 'sound' ? on : idle}`}><Music2 className="h-4 w-4" />{tx("Sounds")}</button>
        <button type="button" onClick={() => setPanel((p) => (p === 'more' ? null : 'more'))} aria-expanded={panel === 'more'} className={`${tool} ${panel === 'more' ? on : idle}`}><MoreHorizontal className="h-4 w-4" />{tx("More")}</button>
      </div>
      <button type="button" onClick={onEnd} disabled={ending} data-testid="end-flex" className="flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-destructive/70 bg-black/60 px-3 text-[11px] font-extrabold text-destructive-foreground ring-1 ring-destructive/40 disabled:opacity-60"><Square className="h-3.5 w-3.5 fill-destructive text-destructive" />{ending ? tx("Ending…") : tx("End Flex")}</button>
    </div>
  </div>;
}
