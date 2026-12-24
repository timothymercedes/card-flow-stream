import { StorageImage } from '@/components/StorageMedia';
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useAuthGate } from "@/hooks/useAuthGate";
import { Plus } from "lucide-react";
import { ProtectedImage } from "@/components/ProtectedMedia";
import { StoryViewer } from "@/components/StoryViewer";
import { StoryComposer } from "@/components/StoryComposer";
import { StoryRing } from "@/components/StoryRing";
import { RailEnd } from "@/components/HomeSection";
import { signStories, groupStories, firstUnreadIndex, loadSeen, type Story } from "@/lib/stories";

/** Horizontal story circles. Pass userId to show only one member's stories (profiles). */
export function StoryRail({ userId, label, variant = "circles", gold = false, limit }: { userId?: string; label?: string; variant?: "circles" | "cards"; /** Gold rings for unviewed stories (Home). */ gold?: boolean; /** Most other members shown (Home: 10); the Add Story control and the View All card are not counted. */ limit?: number } = {}) {
  const { user, profile, loading: authLoading } = useAuth();
  const { requireAuth } = useAuthGate();
  const [stories, setStories] = useState<Story[]>([]);
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<{ group: number; index: number } | null>(null);
  const [compose, setCompose] = useState(false);

  const load = useCallback(async () => {
    let q = supabase.from("stories").select("*").gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(300);
    if (userId) q = q.eq("user_id", userId);
    const { data } = await q;
    const rows = await signStories(data || []);
    setStories(rows);
    setSeen(await loadSeen(user?.id, rows.map((r) => r.id)));
  }, [userId, user?.id]);

  useEffect(() => {
    // Wait for the sign-in, so Stories are not read once as a guest and again as the member.
    if (authLoading) return;
    void load();
    const ch = supabase.channel(`stories-rail-${userId || "all"}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "stories" }, () => void load()).subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [load, userId, authLoading]);

  const groups = groupStories(stories, seen, user?.id);
  const myGroup = groups.findIndex((g) => g.stories[0]!.user_id === user?.id);
  const showAdd = !!user && (!userId || userId === user.id);
  if (userId && !groups.length && !showAdd) return null;
  // Home shows the members who posted most recently; stories past their time are never read at all.
  const newest = (g: (typeof groups)[number]) => g.stories.reduce((a, st) => (st.created_at > a ? st.created_at : a), "");
  const shownOthers = new Set(groups.filter((g) => g.stories[0]!.user_id !== user?.id).sort((a, b) => newest(b).localeCompare(newest(a))).slice(0, limit ?? groups.length).map((g) => g.stories[0]!.user_id));

  return (
    <>
      {variant === "cards" ? (
        <div className="home-rail no-scrollbar flex snap-x gap-3 overflow-x-auto pb-1" role="list" aria-label={label || "Stories"}>
          <div role="listitem" className="shrink-0 snap-start">
            <button aria-label="Add story" onClick={() => { if (requireAuth("post a story")) setCompose(true); }}
              className="pb-card flex h-36 w-24 flex-col items-center justify-center gap-2 bg-linear-to-b from-primary/15 to-card text-center sm:h-44 sm:w-28">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-primary-foreground"><Plus className="h-5 w-5" /></span>
              <span className="px-2 text-xs font-bold">Add Your Story</span>
            </button>
          </div>
          {groups.map((g, gi) => {
            const f = g.stories[0]!;
            const cover = g.stories.at(-1)!;
            const mine = f.user_id === user?.id;
            return (
              <div key={f.user_id} role="listitem" className="shrink-0 snap-start">
                <button aria-label={mine ? "View your story" : `${g.unread ? "New stories" : "Stories"} from @${f.username}`} onClick={() => setOpen({ group: gi, index: firstUnreadIndex(g.stories, seen) })}
                  className={`pb-card relative block h-36 w-24 overflow-hidden bg-muted text-left sm:h-44 sm:w-28 ${g.unread ? "border-primary/70" : ""}`}>
                  {cover.media_type === "image"
                    ? <ProtectedImage src={cover.image_url} alt="" className="absolute inset-0 block h-full w-full object-cover" />
                    : <span aria-hidden="true" className="absolute inset-0 bg-linear-to-br from-highlight/30 via-card to-primary/20" />}
                  <span aria-hidden="true" className="absolute inset-0 bg-linear-to-t from-background/90 via-transparent to-background/40" />
                  <span className="absolute left-2 top-2 flex h-11 w-11 items-center justify-center rounded-full bg-background/70">
                    <StoryRing size={44} seen={g.stories.map((st) => seen.has(st.id))} />
                    <span className="block h-9 w-9 overflow-hidden rounded-full bg-muted">
                      {f.avatar_url ? <StorageImage src={f.avatar_url} loading="lazy" alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-xs font-bold">{f.username[0]?.toUpperCase()}</span>}
                    </span>
                  </span>
                  <span className="absolute inset-x-2 bottom-2 truncate text-xs font-bold">{mine ? "Your story" : f.username}</span>
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className={`home-rail no-scrollbar flex gap-3 overflow-x-auto ${gold ? "" : "mb-3 pb-2"}`} role="list" aria-label={label || "Stories"}>
          {!user && !userId && (
            <button onClick={() => requireAuth("post a story")} className="flex flex-shrink-0 flex-col items-center gap-1" aria-label="Add story">
              <span className={`flex h-[72px] w-[72px] items-center justify-center rounded-full border-2 border-dashed ${gold ? "border-gold/70" : "border-primary"}`}><Plus className={`h-6 w-6 ${gold ? "text-gold" : "text-primary"}`} /></span>
              <span className="text-[10px]">Add story</span>
            </button>
          )}
          {showAdd && (
            <div className="flex flex-shrink-0 flex-col items-center gap-1" role="listitem">
              <div className="relative">
                <button aria-label={myGroup >= 0 ? "View your story" : "Add story"} onClick={() => (myGroup >= 0 ? setOpen({ group: myGroup, index: 0 }) : setCompose(true))}
                  className="relative flex h-[72px] w-[72px] items-center justify-center rounded-full">
                  {myGroup >= 0 && <StoryRing gold={gold} seen={groups[myGroup]!.stories.map((st) => seen.has(st.id))} />}
                  <span className="block h-[60px] w-[60px] overflow-hidden rounded-full bg-muted">
                    {profile?.avatar_url ? <StorageImage src={profile.avatar_url} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center font-bold">{profile?.username?.[0]?.toUpperCase()}</span>}
                  </span>
                </button>
                <button aria-label="Add story" onClick={() => setCompose(true)} className="absolute -bottom-0.5 -right-0.5 rounded-full border-2 border-background bg-primary p-0.5 text-primary-foreground"><Plus className="h-3.5 w-3.5" /></button>
              </div>
              <span className="max-w-[68px] truncate text-[10px]">Your story</span>
            </div>
          )}
          {groups.map((g, gi) => {
            const f = g.stories[0]!;
            if (f.user_id === user?.id && showAdd) return null;
            if (limit !== undefined && !shownOthers.has(f.user_id)) return null;
            return (
              <div key={f.user_id} className="flex flex-shrink-0 flex-col items-center gap-1" role="listitem">
                <button aria-label={`${g.unread ? "New stories" : "Stories"} from @${f.username}`} onClick={() => setOpen({ group: gi, index: firstUnreadIndex(g.stories, seen) })}
                  className="relative flex h-[72px] w-[72px] items-center justify-center rounded-full">
                  <StoryRing gold={gold} seen={g.stories.map((st) => seen.has(st.id))} />
                  <span className="block h-[60px] w-[60px] overflow-hidden rounded-full bg-muted">
                    {f.avatar_url ? <StorageImage src={f.avatar_url} loading="lazy" alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center font-bold">{f.username[0]?.toUpperCase()}</span>}
                  </span>
                </button>
                <span className={`max-w-[68px] truncate text-[10px] ${g.unread ? "font-bold" : "text-muted-foreground"}`}>{f.username}</span>
              </div>
            );
          })}
          {gold && !userId && groups.length === 0 && <p className="self-center pl-1 text-sm text-muted-foreground" data-testid="stories-empty">Share your first Story.</p>}
          {gold && !userId && groups.length > 0 && <RailEnd className="min-h-0! w-28 shrink-0 rounded-2xl p-2! text-[11px]!" />}
        </div>
      )}
      {open && <StoryViewer groups={groups.map((g) => g.stories)} start={open} onClose={() => setOpen(null)} onChanged={load} onSeen={(id) => setSeen((s) => (s.has(id) ? s : new Set(s).add(id)))} />}
      {compose && <StoryComposer onClose={() => setCompose(false)} onPosted={load} />}
    </>
  );
}
