/**
 * Segmented ring around a story avatar: one segment per story, no number.
 * Unseen segments use the brand colour, seen ones fade back.
 */
export function StoryRing({ seen, size = 72, gold = false }: { seen: boolean[]; size?: number; gold?: boolean }) {
  const n = Math.max(1, seen.length);
  const stroke = 3, r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const gap = n > 1 ? Math.min(5, (c / n) * 0.35) : 0;
  const len = c / n - gap;
  return (
    <svg aria-hidden="true" data-story-ring={seen.length} width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="pointer-events-none absolute inset-0 -rotate-90">
      {Array.from({ length: n }, (_, i) => (
        <circle key={i} data-seen={seen[i] ? "true" : "false"} cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap={n > 1 ? "round" : "butt"}
          className={seen[i] ? "stroke-muted-foreground/40" : gold ? "stroke-gold" : "stroke-primary"} strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-(i * c) / n - gap / 2} />
      ))}
    </svg>
  );
}
