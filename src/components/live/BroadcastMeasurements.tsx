// What the seller's own device is really sending right now. Closed by default; it reads nothing until opened.
import { useEffect, useState } from "react";

export function BroadcastMeasurements({ read }: { read: () => Promise<string[] | null> }) {
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<string[] | null>([]);
  useEffect(() => {
    if (!open) return;
    let active = true;
    const tick = () => { void read().then((next) => { if (active) setLines((current) => (next !== null && next.length === 0 && current && current.length > 0 ? current : next)); }); };
    tick();
    const timer = setInterval(tick, 2000);
    return () => { active = false; clearInterval(timer); };
  }, [open, read]);
  return (
    <details data-testid="broadcast-measurements" className="mb-2 rounded-lg border border-border/70 bg-background/60 p-2 text-[11px]" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer font-bold">Broadcast measurements</summary>
      {open && (lines === null
        ? <p className="mt-1 text-muted-foreground">Your broadcast is not connected right now.</p>
        : lines.length === 0
          ? <p className="mt-1 text-muted-foreground">Measuring…</p>
          : <div className="mt-1 space-y-0.5 text-muted-foreground">{lines.map((line) => <p key={line}>{line}</p>)}</div>)}
    </details>
  );
}
