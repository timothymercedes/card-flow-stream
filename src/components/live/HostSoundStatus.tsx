/**
 * The host's own proof that sound is going out: a small level meter fed by the outgoing mix, and a clear warning
 * with one tap to repair it when the browser paused the sound or no microphone is attached. The picture looks
 * normal in both cases, so without this a host cannot tell that viewers hear nothing.
 */
import { useEffect, useState } from "react";
import { MicOff, Volume2 } from "lucide-react";
import { toast } from "sonner";

export function HostSoundStatus({ issue, muted, getLevel, onFix }: { issue: null | "suspended" | "no_microphone"; muted: boolean; getLevel: () => number; onFix: () => Promise<boolean> }) {
  const [level, setLevel] = useState(0);
  const [fixing, setFixing] = useState(false);
  useEffect(() => {
    if (muted || issue) { setLevel(0); return; }
    const timer = setInterval(() => setLevel(getLevel()), 160);
    return () => clearInterval(timer);
  }, [muted, issue, getLevel]);

  if (issue && !muted) {
    return (
      <button type="button" data-testid="host-sound-problem" disabled={fixing}
        onClick={async () => { setFixing(true); try { const ok = await onFix(); if (ok) toast.success("Sound is on — viewers can hear you"); else toast.error(issue === "no_microphone" ? "No microphone found. Allow microphone access for this site, then tap again." : "Sound could not start. Tap again."); } finally { setFixing(false); } }}
        className="inline-flex items-center gap-1.5 rounded-full bg-destructive px-3 py-2 text-xs font-bold text-destructive-foreground shadow-lg ring-2 ring-white/30">
        <MicOff className="h-4 w-4 shrink-0" /> {issue === "no_microphone" ? "No microphone — viewers can't hear you · Tap to fix" : "Sound is paused — viewers can't hear you · Tap to turn on"}
      </button>
    );
  }
  if (muted) return null;
  const bars = [0.04, 0.12, 0.25, 0.45, 0.7];
  return (
    <span data-testid="host-sound-level" role="img" aria-label={level > 0.04 ? "Your microphone is being heard" : "No sound detected from your microphone right now"} title="Outgoing sound level"
      className="inline-flex h-8 items-end gap-0.5 rounded-full bg-black/55 px-2.5 py-1.5 backdrop-blur">
      <Volume2 className="mr-1 h-3.5 w-3.5 self-center text-white/80" />
      {bars.map((t, i) => <span key={i} className={`w-1 rounded-sm ${level >= t ? "bg-emerald-400" : "bg-white/25"}`} style={{ height: `${6 + i * 3}px` }} />)}
    </span>
  );
}
