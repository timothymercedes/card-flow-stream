import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Archive, Award, Lock, Trophy } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { PageHero, Panel } from "@/components/PageKit";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { badgeLabel, summarizeArenaHistory, type ArenaBattleRow, type ArenaHistory } from "@/lib/arenaRetired";
import { tx } from "@/lib/phase2Text";

// PullBid Arena is retired. This address stays so old links and bookmarks land on an explanation instead of
// an error; it starts nothing and only reads the signed-in member's own kept records.
export const Route = createFileRoute("/arena")({
  // Old links carried a category; it is accepted and ignored.
  validateSearch: (): Record<string, never> => ({}),
  head: () => ({ meta: [{ title: "PullBid Arena has been retired — PullBid Live" }, { name: "robots", content: "noindex" }] }),
  component: ArenaRetired,
});

type Kept = { history: ArenaHistory; companions: number; badges: { badge_key: string; earned_at: string }[] };

function ArenaRetired() {
  const { user } = useAuth();
  const [kept, setKept] = useState<Kept | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setKept(null); setFailed(false);
    if (!user) return;
    let live = true;
    void Promise.all([
      supabase.from("arena_battles").select("id,challenger_id,challenger_companion_id,winner_companion_id,battle_type,status,created_at").or(`challenger_id.eq.${user.id},opponent_id.eq.${user.id}`).order("created_at", { ascending: false }).limit(1000),
      supabase.from("arena_companions").select("id", { count: "exact", head: true }).eq("user_id", user.id),
      supabase.from("arena_badges").select("badge_key,earned_at").eq("user_id", user.id).order("earned_at", { ascending: false }),
    ]).then(([battles, companions, badges]) => {
      if (!live) return;
      if (battles.error || companions.error || badges.error) return setFailed(true);
      setKept({ history: summarizeArenaHistory((battles.data ?? []) as ArenaBattleRow[], user.id), companions: companions.count ?? 0, badges: badges.data ?? [] });
    });
    return () => { live = false; };
  }, [user]);
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "—");

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-6">
        <PageHero icon={Archive} tone="gold" eyebrow={tx("Retired")} title={tx("PullBid Arena has been retired")}
          subtitle={tx("Battles, challenges and the Arena shop are closed. Everything you earned stays on your account: XP, levels, achievements, badges and cosmetic rewards.")}
          actions={<>
            <Button asChild><Link to="/rewards">{tx("Open Rewards & Achievements")}</Link></Button>
            <Button asChild variant="outline"><Link to="/vault">{tx("My Vault")}</Link></Button>
          </>} />
        <Panel title={tx("Your Arena history")}>
          {!user ? (
            <p className="text-sm text-muted-foreground">{tx("Sign in to see the Arena history kept on your account.")} <Link to="/auth" search={{ returnTo: "/arena" }} className="font-semibold text-gold underline-offset-2 hover:underline">{tx("Sign In")}</Link></p>
          ) : failed ? (
            <p role="alert" className="text-sm text-muted-foreground">{tx("Your Arena history could not be loaded right now. It is still kept; please try again later.")}</p>
          ) : !kept ? (
            <div aria-busy="true" className="h-16 animate-pulse rounded-lg bg-muted" />
          ) : kept.history.battles === 0 && kept.companions === 0 && kept.badges.length === 0 ? (
            <p className="text-sm text-muted-foreground">{tx("You have no Arena history on this account.")}</p>
          ) : (
            <div className="space-y-4" data-testid="arena-history">
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {([[tx("Battles"), kept.history.battles], [tx("Wins"), kept.history.wins], [tx("Losses"), kept.history.losses], [tx("Companions"), kept.companions]] as const).map(([label, value]) => (
                  <div key={label} className="rounded-lg border border-border p-3"><dt className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</dt><dd className="text-xl font-bold text-gold">{value.toLocaleString()}</dd></div>
                ))}
              </dl>
              {kept.history.battles > 0 && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Trophy className="h-3.5 w-3.5 text-gold" aria-hidden="true" />{tx("First battle {{label}}", { label: date(kept.history.firstAt) })} · {tx("last battle {{label}}", { label: date(kept.history.lastAt) })}</p>}
              {kept.badges.length > 0 && (
                <ul className="flex flex-wrap gap-2" aria-label={tx("Arena badges you earned")}>
                  {kept.badges.map((b) => <li key={b.badge_key} className="inline-flex items-center gap-1.5 rounded-full bg-gold/10 px-3 py-1 text-xs font-semibold text-gold ring-1 ring-gold/30"><Award className="h-3.5 w-3.5" aria-hidden="true" />{badgeLabel(b.badge_key)} · {date(b.earned_at)}</li>)}
                </ul>
              )}
            </div>
          )}
        </Panel>
        <p className="flex items-start gap-2 text-xs text-muted-foreground"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />{tx("Your real cards were never part of Arena battles. My Vault, PB Trade, Rewards, the Daily Crate, Live Auctions and Flex Live are unchanged.")}</p>
      </div>
    </AppShell>
  );
}
