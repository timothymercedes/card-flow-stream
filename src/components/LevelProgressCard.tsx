import { Link } from "@tanstack/react-router";
import { ChevronRight, Trophy } from "lucide-react";
import { useProgression } from "@/hooks/useProgression";
import { levelProgress } from "@/lib/progression";
import { tx } from "@/lib/phase2Text";

/**
 * Level and XP for the signed-in member, shown in the Discover panel under the profile card.
 * It only displays the member's existing progression record (which follows the account on every
 * device and refreshes when XP is earned); it never changes XP, levels or their rules.
 */
export function LevelProgressCard() {
  const { progression, loading } = useProgression();
  if (loading && !progression) {
    return <div aria-hidden="true" className="h-24 animate-pulse rounded-2xl border border-gold/20 bg-card" />;
  }
  if (!progression) return null;
  const p = levelProgress(progression.xp);
  const xp = (n: number) => n.toLocaleString();
  return (
    <Link
      to="/rewards"
      data-testid="level-progress"
      aria-label={tx("Level {{level}}. {{remaining}} XP to reach level {{next}}. Open Rewards & Achievements", { level: p.level, remaining: xp(p.remaining), next: p.level + 1 })}
      className="group block rounded-2xl border border-gold/35 bg-linear-to-br from-black via-card to-black p-4 shadow-sm transition-colors hover:border-gold/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
    >
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold/15 text-gold ring-1 ring-gold/40">
          <Trophy className="h-5 w-5" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{tx("Your level")}</span>
          <span className="block truncate text-lg font-black leading-tight text-gold">{tx("Level {{level}}", { level: p.level })}</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-gold" aria-hidden="true" />
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={p.needed}
        aria-valuenow={p.current}
        aria-label={tx("XP progress to the next level")}
        className="mt-3 h-2 overflow-hidden rounded-full bg-white/10"
      >
        <span className="block h-full rounded-full bg-gold transition-[width] duration-500" style={{ width: `${p.pct}%` }} />
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-2 text-xs">
        <span className="font-semibold tabular-nums text-foreground">{xp(p.current)} / {xp(p.needed)} XP</span>
        <span className="text-right tabular-nums text-muted-foreground">{tx("{{remaining}} XP to level {{next}}", { remaining: xp(p.remaining), next: p.level + 1 })}</span>
      </div>
    </Link>
  );
}
