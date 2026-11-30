import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useAuthGate } from "@/hooks/useAuthGate";
import { SocialEngagement, PhotoHeart } from "@/components/SocialEngagement";
import { AppShell } from "@/components/AppShell";
import { Pencil, Trash2, History, X, Check, Sparkles, Plus, MessageCircle, Send } from "lucide-react";
import { toast } from "sonner";
import { StoryRail } from "@/components/StoryRail";
import { SellerBadge } from "@/components/SellerBadge";
import { LISTING_CATEGORIES, categoryEmoji, categoryLabel } from "@/lib/listingCategories";
import { useRealtimeChannel } from "@/lib/realtime";
import { Button } from '@/components/ui/button';

export const Route = createFileRoute("/feed")({ component: Feed, head: () => ({ meta: [{title:"Community Feed — PullBid Live"},{name:"description",content:"Posts, photos and conversations from the PullBid Live community."},{property:"og:title",content:"Community Feed — PullBid Live"},{property:"og:description",content:"Join conversations and share your collecting moments on PullBid Live."},{property:"og:type",content:"website"},{name:"twitter:card",content:"summary"}] }) });

type Post = { id: string; user_id: string; username: string; caption: string; image_url: string | null; created_at: string; allow_comments: boolean };
type Edit = { id: string; post_id: string; prev_caption: string | null; prev_image_url: string | null; action: string; edited_at: string };
type HypePost = { id: string; title: string; body: string; category: string | null; image_url: string | null; created_at: string; source: string };

function Feed() {
  const { user, profile } = useAuth();
  const { requireAuth } = useAuthGate();
  const nav = useNavigate();
  const [posts, setPosts] = useState<Post[]>([]);
  const [hype, setHype] = useState<HypePost[]>([]);
  const [caption, setCaption] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [editAllowComments, setEditAllowComments] = useState(true);
  const [historyFor, setHistoryFor] = useState<Post | null>(null);
  const [history, setHistory] = useState<Edit[]>([]);
  const [filter, setFilter] = useState<"all" | "stories" | "drops">("all");
  const [isAdmin, setIsAdmin] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [newAllowComments, setNewAllowComments] = useState(true);

  async function load() {
    const [{ data: ps }, { data: hs }] = await Promise.all([
      supabase.from("posts").select("*").order("created_at", { ascending: false }).limit(50),
      supabase.from("ai_hype_posts").select("*").order("created_at", { ascending: false }).limit(20),
    ]);
    setPosts((ps as Post[]) || []);
    setHype((hs as HypePost[]) || []);
  }

  useEffect(() => { load(); }, []);
  useRealtimeChannel({ name: "feed-all" }, (ch) => ch
    .on("postgres_changes" as any, { event: "*", schema: "public", table: "posts" } as any, () => load())
    .on("postgres_changes" as any, { event: "*", schema: "public", table: "ai_hype_posts" } as any, () => load()));

  useEffect(() => {
    if (!user) { setIsAdmin(false); return; }
    supabase.rpc("has_role", { _user_id: user.id, _role: "admin" } as any)
      .then(({ data }) => setIsAdmin(!!data));
  }, [user]);

  async function post() {
    if (!requireAuth("post to the feed")) return;
    if (!profile) return;
    if (!caption.trim()) return;
    await supabase.from("posts").insert({ user_id: profile.id, username: profile.username, caption, allow_comments: newAllowComments });
    setCaption("");
    setNewAllowComments(true);
    load();
    toast.success("Posted!");
  }

  async function toggleAllowComments(p: Post) {
    if (!user || user.id !== p.user_id) return;
    const next = !p.allow_comments;
    await supabase.from("posts").update({ allow_comments: next }).eq("id", p.id);
    setPosts((prev) => prev.map((x) => x.id === p.id ? { ...x, allow_comments: next } : x));
    toast.success(next ? "Comments enabled" : "Comments disabled");
  }

  async function saveEdit(p: Post) {
    if (!user || user.id !== p.user_id) return;
    if (!editText.trim()) return toast.error("Caption required");
    await supabase.from("post_edits").insert({
      post_id: p.id, user_id: user.id,
      prev_caption: p.caption, prev_image_url: p.image_url, action: "edit",
    });
    await supabase.from("posts").update({ caption: editText, allow_comments: editAllowComments }).eq("id", p.id);
    setEditingId(null);
    toast.success("Updated");
    load();
  }

  async function remove(p: Post) {
    if (!user || user.id !== p.user_id) return;
    if (!confirm("Delete this post?")) return;
    await supabase.from("post_edits").insert({
      post_id: p.id, user_id: user.id,
      prev_caption: p.caption, prev_image_url: p.image_url, action: "delete",
    });
    const { error: delErr } = await (supabase.rpc as any)("soft_delete_post", { _post_id: p.id });
    if (delErr) return toast.error(delErr.message);
    toast.success("Deleted");
    load();
  }

  async function openHistory(p: Post) {
    setHistoryFor(p);
    const { data } = await supabase.from("post_edits").select("*").eq("post_id", p.id).order("edited_at", { ascending: false });
    setHistory((data as Edit[]) || []);
  }

  async function generateHype() {
    setGenerating(true);
    try {
      const { data, error } = await supabase.functions.invoke("generate-hype-post", { body: {} });
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);
      toast.success("Hype post generated! ✨");
      load();
    } catch (e: any) {
      toast.error(e.message || "Failed to generate");
    } finally {
      setGenerating(false);
    }
  }

  async function deleteHype(id: string) {
    if (!confirm("Delete this hype post?")) return;
    const { error } = await supabase.from("ai_hype_posts").delete().eq("id", id);
    if (error) toast.error(error.message); else load();
  }

  // Personalized merge: interleave posts + AI hype, filter by user interests if any
  const interests = profile?.interests as string[] | undefined;
  const merged = useMemo(() => {
    const items: Array<{ kind: "post"; data: Post } | { kind: "hype"; data: HypePost }> = [];
    if (filter !== "drops") posts.forEach((p) => items.push({ kind: "post", data: p }));
    if (filter !== "stories") {
      let h = hype;
      if (interests && interests.length > 0) {
        const matched = h.filter((x) => x.category && interests.includes(x.category));
        if (matched.length > 0) h = matched;
      }
      h.forEach((p) => items.push({ kind: "hype", data: p }));
    }
    items.sort((a, b) => new Date(b.data.created_at).getTime() - new Date(a.data.created_at).getTime());
    return items;
  }, [posts, hype, filter, interests]);

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-3xl px-4 py-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight lg:text-3xl">Feed</h1>
            <p className="text-xs text-muted-foreground">Stories, drops, and live moments from people you follow</p>
          </div>
          {isAdmin && (
            <button onClick={generateHype} disabled={generating}
              className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-3 py-1.5 text-xs font-bold text-primary ring-1 ring-primary/30 disabled:opacity-50">
              <Sparkles className="h-3.5 w-3.5" /> {generating ? "..." : "AI Hype"}
            </button>
          )}
        </div>

        <StoryRail />

        <div className="sticky top-0 z-20 -mx-4 mb-3 flex gap-1.5 overflow-x-auto border-b border-border/60 bg-background/85 px-4 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/70">
          {(["all", "stories", "drops"] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)}
              className={`flex-shrink-0 rounded-full px-3 py-1.5 text-xs font-bold transition ${filter === f ? "bg-primary text-primary-foreground shadow-[var(--shadow-primary)]" : "bg-card/60 text-muted-foreground ring-1 ring-border/60 hover:bg-card hover:text-foreground"}`}>

              {f === "all" ? "All" : f === "stories" ? "Posts" : "🔥 Drops"}
            </button>
          ))}
        </div>

        <div className="mb-4 rounded-xl bg-card p-3">
          <textarea value={caption} onChange={(e) => setCaption(e.target.value)} placeholder={user ? "Share an update..." : "Sign in to post"} disabled={!user} rows={2} className="w-full resize-none rounded-lg bg-input px-3 py-2 text-sm outline-none disabled:opacity-50" />
          <div className="mt-2 flex items-center justify-between">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={newAllowComments}
                onChange={(e) => setNewAllowComments(e.target.checked)}
                className="h-4 w-4 rounded accent-primary"
              />
              Allow comments
            </label>
            <button onClick={post} disabled={!user || !caption.trim()} className="rounded-lg bg-primary px-6 py-2 text-sm font-bold text-primary-foreground disabled:opacity-50">Post</button>
          </div>
        </div>

        {merged.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">Nothing yet</p>}
        <div className="space-y-3">
          {merged.map((item) => {
            if (item.kind === "hype") {
              const h = item.data;
              return (
                <div key={"h-" + h.id} className="relative overflow-hidden rounded-xl border border-primary/30 bg-gradient-to-br from-primary/10 to-live/5 p-3">
                  <div className="mb-1 flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-primary">
                      <Sparkles className="h-3 w-3" /> AI Drop Alert {h.category && `· ${categoryEmoji(h.category)} ${categoryLabel(h.category)}`}
                    </div>
                    {isAdmin && (
                      <button onClick={() => deleteHype(h.id)} className="rounded-full p-1 text-muted-foreground hover:bg-muted">
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  <p className="text-sm font-bold">{h.title}</p>
                  <p className="mt-1 text-sm">{h.body}</p>
                  <p className="mt-2 text-[10px] text-muted-foreground">{new Date(h.created_at).toLocaleString()}</p>
                </div>
              );
            }
            const p = item.data;
            const mine = user?.id === p.user_id;
            const isEditing = editingId === p.id;
            return (
              <div id={`post-${p.id}`} key={p.id} className="relative rounded-xl bg-card p-3">
                  <div className="flex items-center justify-between">
                  <SellerBadge sellerId={p.user_id} username={p.username} />
                  <div className="flex items-center gap-1">
                    <button onClick={() => openHistory(p)} className="rounded-full p-1 text-muted-foreground hover:bg-muted" title="History"><History className="h-3.5 w-3.5" /></button>
                    {mine && !isEditing && (
                      <>
                        <button onClick={() => { setEditingId(p.id); setEditText(p.caption); setEditAllowComments(p.allow_comments); }} className="rounded-full p-1 text-muted-foreground hover:bg-muted"><Pencil className="h-3.5 w-3.5" /></button>
                        <button onClick={() => remove(p)} className="rounded-full p-1 text-muted-foreground hover:bg-muted"><Trash2 className="h-3.5 w-3.5" /></button>
                      </>
                    )}
                  </div>
                </div>
                {isEditing ? (
                  <div className="mt-1">
                    <textarea value={editText} onChange={(e) => setEditText(e.target.value)} rows={2} className="w-full resize-none rounded-lg bg-input px-3 py-2 text-sm outline-none" />
                    <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={editAllowComments}
                        onChange={(e) => setEditAllowComments(e.target.checked)}
                        className="h-4 w-4 rounded accent-primary"
                      />
                      Allow comments
                    </label>
                    <div className="mt-2 flex gap-2">
                      <button onClick={() => saveEdit(p)} className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-primary py-1.5 text-xs font-bold text-primary-foreground"><Check className="h-3 w-3" /> Save</button>
                      <button onClick={() => setEditingId(null)} className="rounded-lg bg-muted px-3 py-1.5 text-xs"><X className="h-3 w-3" /></button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 text-sm">{p.caption}</p>
                )}
                {p.image_url && <img src={p.image_url} className="mt-2 max-h-64 w-full rounded-lg object-cover" alt="" />}
                {p.image_url && <PhotoHeart source="feed" postId={p.id} photoId={p.id} />}
                <SocialEngagement source="feed" postId={p.id} allowComments={p.allow_comments} />
                {mine && <Button variant="ghost" size="sm" onClick={() => toggleAllowComments(p)}>{p.allow_comments ? "Comments on" : "Comments off"}</Button>}

              </div>
            );
          })}
        </div>
      </div>

      {historyFor && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center" onClick={() => setHistoryFor(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl bg-card p-4">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-bold">Post history</p>
              <button onClick={() => setHistoryFor(null)}><X className="h-4 w-4" /></button>
            </div>
            <div className="mb-2 rounded-lg bg-muted/40 p-2 text-xs">
              <p className="text-[10px] text-muted-foreground">Current</p>
              <p>{historyFor.caption}</p>
            </div>
            {history.length === 0 && <p className="py-4 text-center text-xs text-muted-foreground">No prior versions</p>}
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {history.map((h) => (
                <div key={h.id} className="rounded-lg bg-muted/20 p-2 text-xs">
                  <p className="text-[10px] text-muted-foreground">{h.action} • {new Date(h.edited_at).toLocaleString()}</p>
                  <p className="mt-1 line-clamp-3">{h.prev_caption}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}


    </AppShell>
  );
}
