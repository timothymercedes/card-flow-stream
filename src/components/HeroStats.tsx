import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Flame } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

type Stats = { live: number | null; collectors: number | null; listings: number | null };

function Stat({ value, label, accent }: { value: number | null; label: string; accent?: boolean }) {
  return (
    <div className="flex items-baseline justify-center gap-1.5 whitespace-nowrap">
      <span aria-label={value === null ? `${label} unavailable` : undefined} className={`text-sm font-black tabular-nums ${accent ? "text-primary" : ""}`}>{value?.toLocaleString() ?? "—"}</span>
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
    </div>
  );
}

/** The hero's Live Now, collector and listing figures and the member's streak. Real counts; a figure that could not be read shows a dash, never zero. */
export function HeroStats() {
  const { t } = useTranslation();
  const { user, profile } = useAuth();
  const [stats, setStats] = useState<Stats>({ live: null, collectors: null, listings: null });
  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      supabase.from("live_streams").select("id", { count: "exact", head: true }).eq("status", "live").eq("is_demo", false).eq("is_private", false),
      user ? supabase.from("profiles").select("*", { count: "exact", head: true }) : { count: null },
      supabase.from("listings").select("id", { count: "exact", head: true }).eq("channel", "marketplace").eq("visibility", "public").eq("is_demo", false).is("closed_at", null).gt("expires_at", new Date().toISOString()),
    ]).then(([live, collectors, listings]) => { if (!cancelled) setStats({ live: live.count, collectors: collectors.count, listings: listings.count }); }, () => {});
    return () => { cancelled = true; };
  }, [user?.id]);
  return (
    <div className="flex max-w-full flex-wrap items-center justify-center gap-x-5 gap-y-1 rounded-full border border-gold/30 bg-card/40 px-6 py-2 text-[11px] shadow-[var(--shadow-xs)] backdrop-blur">
      <Stat value={stats.live} label={t("home.stats_live")} accent />
      <span aria-hidden="true" className="h-4 w-px bg-gold/30" />
      {stats.collectors !== null && (<>
        <Stat value={stats.collectors} label={t("home.stats_collectors")} />
        <span aria-hidden="true" className="h-4 w-px bg-gold/30" />
      </>)}
      <Stat value={stats.listings} label={t("home.stats_listings")} />
      {profile && (profile.current_streak ?? 0) > 0 && (
        <span className="flex shrink-0 items-center gap-1 rounded-full bg-orange-500/15 px-2.5 py-1 text-xs font-bold text-orange-500" title={`Longest streak: ${profile.longest_streak ?? 0} days`}>
          <Flame className="h-3.5 w-3.5" /> {profile.current_streak}d
        </span>
      )}
    </div>
  );
}
