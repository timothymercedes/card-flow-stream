import { Button } from "@/components/ui/button";
import { Progress as ProgressBar } from "@/components/ui/progress";
import { questPeriods, currentQuestProgress } from "@/lib/questPeriods";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/AppShell";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useProgression } from "@/hooks/useProgression";
import { progressToNextLevel, openDailyCrate, RARITY_STYLE, type CrateReward } from "@/lib/progression";
import { Trophy, Flame, Zap, CheckCircle2, Lock, Gift, Sparkles, Gem, RefreshCw } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/quests")({
  head: () => ({ meta: [
    { title: "Quests & Achievements — PullBid Live" },
    { name: "description", content: "Daily quests, XP progression, and unlockable achievements on PullBid Live." },
    { property: "og:title", content: "Quests & Achievements — PullBid Live" },
    { property: "og:description", content: "Track your real quest progress, streaks, daily crate and earned achievements." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: QuestsPage,
});

type Quest = { slug: string; title: string; description: string; xp_reward: number; target: number; kind: string };
type Progress = { quest_slug: string; progress: number; period_key: string; completed_at: string | null };
type Achievement = { id: string; slug: string; title: string; description: string; xp_reward: number; category: string; is_secret: boolean };

function QuestsPage() {
  useTxLanguage();
  const { user } = useAuth();
  const { progression, refresh: refreshProgression } = useProgression();
  const [readState, setReadState] = useState<"loading" | "ready" | "error">("loading");
  const requestVersion = useRef(0);
  const [quests, setQuests] = useState<Quest[]>([]);
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [unlocked, setUnlocked] = useState<Set<string>>(new Set());
  const [crateOpenedToday, setCrateOpenedToday] = useState(false);
  const [ownedRewards, setOwnedRewards] = useState<string[]>([]);
  const [opening, setOpening] = useState(false);
  const [lastReward, setLastReward] = useState<CrateReward | null>(null);

  const refresh = useCallback(async () => {
    const version = ++requestVersion.current;
    setReadState("loading");
    try {
      const periods = questPeriods(new Date());
      const [qs, ach] = await Promise.all([
        supabase.from("daily_quests").select("slug,title,description,xp_reward,target,kind").eq("is_active", true).order("sort_order"),
        supabase.from("achievements").select("id,slug,title,description,xp_reward,category,is_secret").order("sort_order"),
      ]);
      if (qs.error || ach.error) throw new Error("read");
      const nextQuests = (qs.data ?? []) as Quest[];
      let nextProgress: Record<string, Progress> = {}, nextUnlocked = new Set<string>(), nextOpened = false, nextOwned: string[] = [];
      if (user?.id) {
        const [prog, ua, cs, rw] = await Promise.all([
          supabase.from("user_quest_progress").select("quest_slug,progress,period_key,completed_at").eq("user_id", user.id).in("period_key", [periods.day, periods.week]),
          supabase.from("user_achievements").select("achievement_id").eq("user_id", user.id),
          supabase.from("user_crate_state").select("last_opened_date").eq("user_id", user.id).maybeSingle(),
          supabase.from("user_rewards").select("reward_slug").eq("user_id", user.id),
        ]);
        if (prog.error || ua.error || cs.error || rw.error) throw new Error("read");
        nextProgress = currentQuestProgress(nextQuests, (prog.data ?? []) as Progress[], periods);
        nextUnlocked = new Set((ua.data ?? []).map(row => row.achievement_id));
        nextOpened = cs.data?.last_opened_date === periods.day;
        nextOwned = (rw.data ?? []).map(row => row.reward_slug);
      }
      if (version !== requestVersion.current) return;
      setQuests(nextQuests); setAchievements((ach.data ?? []) as Achievement[]);
      setProgress(nextProgress); setUnlocked(nextUnlocked); setCrateOpenedToday(nextOpened); setOwnedRewards(nextOwned);
      setReadState("ready");
    } catch { if (version === requestVersion.current) setReadState("error"); }
  }, [user?.id]);
  useEffect(() => {
    setQuests([]); setAchievements([]); setProgress({}); setUnlocked(new Set()); setOwnedRewards([]); setCrateOpenedToday(false); setLastReward(null);
    void refresh();
    const visible = () => { if (document.visibilityState === "visible") { void refresh(); void refreshProgression(); } };
    window.addEventListener("focus", visible); document.addEventListener("visibilitychange", visible);
    return () => { requestVersion.current++; window.removeEventListener("focus", visible); document.removeEventListener("visibilitychange", visible); };
  }, [refresh, refreshProgression]);

  const handleOpenCrate = async () => {
    if (opening || crateOpenedToday || readState !== "ready" || !user) return;
    setOpening(true);
    const reward = await openDailyCrate().catch(() => null);
    setOpening(false);
    if (!reward) { toast.error("Couldn't open crate. Try again."); return; }
    if (reward.already_opened) { setCrateOpenedToday(true); toast("You already opened today's crate."); return; }
    setCrateOpenedToday(true);
    setLastReward(reward);
    if (reward.reward_slug && reward.kind !== "xp") setOwnedRewards((p) => [...new Set([...p, reward.reward_slug ?? ""])]);
    toast.success(`${reward.reward_name} • +${reward.xp_bonus} XP`);
    void refreshProgression(); void refresh();
  };

  if (readState !== "ready") return <AppShell><div className="mx-auto max-w-3xl px-4 py-8"><h1 className="text-2xl font-bold">Quests &amp; Achievements</h1><p role={readState === "error" ? "alert" : "status"} className="mt-4 text-sm text-muted-foreground">{readState === "error" ? tx("Quests and rewards could not be loaded.") : tx("Loading quests and rewards…")}</p>{readState === "error" && <Button variant="outline" className="mt-4" onClick={() => void refresh()}><RefreshCw />{tx("Retry")}</Button>}</div></AppShell>;
  const lvl = progression ? progressToNextLevel(progression.xp) : null;

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl px-4 py-4 space-y-4">
        <header className="flex items-center justify-between gap-3"><h1 className="text-xl font-bold">Quests &amp; Achievements</h1><Button variant="outline" size="icon" aria-label={tx("Refresh rewards")} title={tx("Refresh rewards")} onClick={() => { void refresh(); void refreshProgression(); }}><RefreshCw /></Button></header>
        {/* Hero — level + XP */}
        {progression && (
          <div className="pb-panel border-gold/30 p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest opacity-80">Your level</p>
                <p className="text-4xl font-extrabold leading-none">Lv {progression.level}</p>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-bold uppercase tracking-widest opacity-80 flex items-center justify-end gap-1"><Flame className="h-3 w-3" /> Streak</p>
                <p className="text-2xl font-extrabold">{progression.login_streak}d</p>
              </div>
            </div>
            <ProgressBar className="mt-3 h-2" value={lvl?.pct ?? 0} />
            <p className="mt-1 text-[11px] font-bold opacity-90 flex items-center gap-1"><Zap className="h-3 w-3" /> {lvl?.current.toLocaleString()} / {lvl?.needed.toLocaleString()} XP — {progression.lifetime_xp.toLocaleString()} lifetime</p>
          </div>
        )}

        {/* Daily crate */}
        <section>
          <h2 className="mb-2 px-1 text-xs font-extrabold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
            <Gift className="h-3.5 w-3.5" /> Daily Crate
          </h2>
          <div className="pb-panel border-gold/30 p-4">
            <div className="flex items-center gap-4">
              <Button
                aria-label="Open daily crate"
                onClick={handleOpenCrate}
                disabled={opening || crateOpenedToday || !user}
                className="relative grid h-20 w-20 shrink-0 place-items-center rounded-lg"
              >
                {opening ? <Sparkles className="h-8 w-8 animate-spin" /> : crateOpenedToday ? <CheckCircle2 className="h-8 w-8" /> : <Gift className="h-9 w-9" />}
              </Button>
              <div className="min-w-0 flex-1">
                {!user ? (
                  <p className="text-sm font-bold">Sign in to open your daily crate.</p>
                ) : crateOpenedToday ? (
                  <>
                    <p className="text-sm font-extrabold">Crate opened! 🎉</p>
                    <p className="text-[11px] text-muted-foreground">Come back tomorrow for another free crate.</p>
                  </>
                ) : (
                  <>
                    <p className="text-sm font-extrabold">Open today's free crate</p>
                    <p className="text-[11px] text-muted-foreground">Win XP boosts, badges, titles, frames & themes — purely digital rewards.</p>
                  </>
                )}
                {lastReward && lastReward.reward_name && (
                  <div className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-extrabold ring-2 ${RARITY_STYLE[lastReward.rarity ?? "common"]?.ring ?? "ring-slate-400"} ${RARITY_STYLE[lastReward.rarity ?? "common"]?.text ?? ""}`}>
                    <Gem className="h-3 w-3" /> {lastReward.reward_name}
                    <span className="uppercase opacity-70">{lastReward.rarity}</span>
                  </div>
                )}
              </div>
            </div>
            {ownedRewards.length > 0 && (
              <p className="mt-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{ownedRewards.length} cosmetic{ownedRewards.length === 1 ? "" : "s"} collected</p>
            )}
          </div>
        </section>

        {/* Daily quests */}

        <section>
          <h2 className="mb-2 px-1 text-xs font-extrabold uppercase tracking-widest text-muted-foreground">Daily & Weekly Quests</h2>
          <div className="space-y-2">
            {quests.map((q) => {
              const p = progress[q.slug];
              const done = !!p?.completed_at;
              const cur = Math.min(q.target, p?.progress ?? 0);
              const pct = Math.round((cur / q.target) * 100);
              return (
                <div key={q.slug} className={`rounded-2xl border p-3 ${done ? "border-primary/50 bg-primary/10" : "border-border bg-card"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 text-sm font-bold">
                        {done && <CheckCircle2 className="h-4 w-4 text-primary" />}
                        {q.title}
                        <span className="rounded-full bg-gold/15 px-1.5 text-[9px] font-extrabold uppercase text-gold">{q.kind}</span>
                      </p>
                      <p className="text-[11px] text-muted-foreground">{q.description}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-gold px-2 py-1 text-[10px] font-extrabold text-gold-foreground">+{q.xp_reward} XP</span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className={`h-full transition-[width] duration-500 ${done ? "bg-primary" : "bg-primary"}`} style={{ width: `${pct}%` }} />
                  </div>
                  <p className="mt-1 text-right text-[10px] tabular-nums text-muted-foreground">{cur}/{q.target}</p>
                </div>
              );
            })}
            {quests.length === 0 && <p className="py-6 text-center text-xs text-muted-foreground">No active quests.</p>}
          </div>
        </section>

        {/* Achievements */}
        <section>
          <h2 className="mb-2 px-1 text-xs font-extrabold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
            <Trophy className="h-3.5 w-3.5" /> Achievements ({unlocked.size}/{achievements.length})
          </h2>
          <div className="grid grid-cols-2 gap-2">
            {achievements.map((a) => {
              const got = unlocked.has(a.id);
              const hidden = a.is_secret && !got;
              return (
                <div key={a.id} className={`rounded-2xl border p-3 ${got ? "border-gold/50 bg-gold/10" : "border-border bg-card opacity-70"}`}>
                  <div className="flex items-center justify-between">
                    {got ? <Trophy className="h-5 w-5 text-gold" /> : <Lock className="h-4 w-4 text-muted-foreground" />}
                    <span className="rounded-full bg-muted px-1.5 text-[9px] font-bold uppercase tracking-wider text-muted-foreground">{a.category}</span>
                  </div>
                  <p className="mt-1.5 text-xs font-extrabold">{hidden ? "???" : a.title}</p>
                  <p className="text-[10px] text-muted-foreground line-clamp-2">{hidden ? "Secret achievement." : a.description}</p>
                  <p className="mt-1 text-[10px] font-bold text-gold">+{a.xp_reward} XP</p>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
