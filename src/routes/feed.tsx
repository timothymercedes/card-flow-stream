import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useAuthGate } from "@/hooks/useAuthGate";
import { SocialEngagement, PhotoHeart } from "@/components/SocialEngagement";
import { AppShell } from "@/components/AppShell";
import { Pencil, Trash2, History, X, Check, Sparkles, Plus, MessageCircle, Send, ImagePlus } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { publishFeedPhoto } from "@/lib/feedPhoto.functions";
import { FEED_PHOTO_BUCKET, FEED_PHOTO_TYPES, feedPhotoFileProblem, feedPhotoPath } from "@/lib/feedPhoto";
import { toast } from "sonner";
import { StoryRail } from "@/components/StoryRail";
import { SellerBadge } from "@/components/SellerBadge";
import { LISTING_CATEGORIES, categoryEmoji, categoryLabel } from "@/lib/listingCategories";
import { useRealtimeChannel } from "@/lib/realtime";
import { Button } from '@/components/ui/button';
import { useQuery } from "@tanstack/react-query";
import { loadFeedProfilePosts } from "@/lib/feedProfilePosts.functions";
import type { FeedProfilePost } from "@/lib/feedProfilePosts";
import { PersonalVisitorMedia } from "@/components/PersonalVisitorMedia";
import { z } from 'zod';
import { zodValidator } from '@tanstack/zod-adapter';
import { useCommunityFeed } from '@/hooks/useCommunityFeed';
import { hashtags, matchesFeedSearch } from '@/lib/communityFeed';
import { FeedCaption } from '@/components/FeedCaption';
import { FeedPhotoItem } from '@/components/FeedPhotoItem';
import { Input } from '@/components/ui/input';
import { RefreshCw, Search } from 'lucide-react';

export const Route = createFileRoute("/feed")({ validateSearch: zodValidator(z.object({ q: z.string().max(200).optional() })), component: Feed, head: () => ({ meta: [{title:"Community Feed — PullBid Live"},{name:"description",content:"Posts, photos and conversations from the PullBid Live community."},{property:"og:title",content:"Community Feed — PullBid Live"},{property:"og:description",content:"Join conversations and share your collecting moments on PullBid Live."},{property:"og:type",content:"website"},{name:"twitter:card",content:"summary"}] }) });

type Post = { id: string; user_id: string; username: string; caption: string; image_url: string | null; created_at: string; allow_comments: boolean; moderation_status?: string };
type Edit = { id: string; post_id: string; prev_caption: string | null; prev_image_url: string | null; action: string; edited_at: string };
const PROFILE_AUDIENCE_NOTE: Record<string, string> = { only_me: "Only you see this", followers: "Followers only", friends: "Close friends only" };
type HypePost = { id: string; title: string; body: string; category: string | null; image_url: string | null; created_at: string; source: string };

function Feed() {
  const { user, profile } = useAuth();
  const { requireAuth } = useAuthGate();
  const nav = useNavigate();
  const { q = '' } = Route.useSearch();
  const [search, setSearch] = useState(q);
  const [debouncedSearch, setDebouncedSearch] = useState(q);
  const [view, setView] = useState<'latest' | 'following' | 'relevant'>('latest');
  useEffect(() => { setSearch(q); }, [q]);
  useEffect(() => { const timer = setTimeout(() => setDebouncedSearch(search), 250); return () => clearTimeout(timer); }, [search]);
  const following = useQuery({ queryKey: ['feed-following', user?.id], enabled: !!user,
    queryFn: async () => {
      const result = await supabase.from('follows').select('followee_id').eq('follower_id', user?.id ?? '').limit(1000);
      if (result.error) throw new Error('Following list unavailable.');
      return (result.data ?? []).map(row => row.followee_id);
    } });
  const feed = useCommunityFeed(user?.id, debouncedSearch, view === 'following' ? (following.data ?? []) : null);
  const posts = feed.posts;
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
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const publishPhoto = useServerFn(publishFeedPhoto);
  // Posts made on personal profiles; the server decides which ones this viewer may see.
  const fetchProfilePosts = useServerFn(loadFeedProfilePosts);
  const profilePostsQuery = useQuery({ queryKey: ["feed-profile-posts", user?.id ?? "guest"], queryFn: () => fetchProfilePosts(), staleTime: 30_000, refetchInterval: 60_000 });
  const profilePosts = profilePostsQuery.data?.posts;

  useEffect(() => {
    if (!photo) { setPhotoUrl(null); return; }
    const url = URL.createObjectURL(photo);
    setPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  function choosePhoto(file: File | undefined) {
    if (photoInput.current) photoInput.current.value = "";
    if (!file) return;
    const problem = feedPhotoFileProblem(file);
    if (problem) { toast.error(problem); return; }
    setPhoto(file);
  }

  async function load() {
    window.dispatchEvent(new Event('community-posts-changed'));
    void profilePostsQuery.refetch();
    const { data: hs } = await supabase.from('ai_hype_posts').select('*').order('created_at', { ascending: false }).limit(20);
    setHype((hs as HypePost[]) || []);
  }

  useEffect(() => { load(); }, []);
  useRealtimeChannel({ name: "feed-all" }, (ch) => ch
    .on("postgres_changes" as any, { event: "*", schema: "public", table: "ai_hype_posts" } as any, () => load()));

  useEffect(() => {
    if (!user) { setIsAdmin(false); return; }
    supabase.rpc("has_role", { _user_id: user.id, _role: "admin" } as any)
      .then(({ data }) => setIsAdmin(!!data));
  }, [user]);

  async function post() {
    if (!requireAuth("post to the feed")) return;
    if (!profile || posting) return;
    const text = caption.trim();
    if (!text && !photo) return;
    setPosting(true);
    try {
      if (photo) {
        const extension = FEED_PHOTO_TYPES[photo.type];
        if (!extension) throw new Error("Choose a JPG, PNG or WebP photo.");
        const path = feedPhotoPath(profile.id, crypto.randomUUID(), extension);
        const up = await supabase.storage.from(FEED_PHOTO_BUCKET).upload(path, photo, { contentType: photo.type, upsert: false });
        if (up.error) throw new Error("Photo upload failed. Please try again.");
        let res: Awaited<ReturnType<typeof publishPhoto>>;
        try { res = await publishPhoto({ data: { path, caption: text, allowComments: newAllowComments } }); }
        catch (e) { await supabase.storage.from(FEED_PHOTO_BUCKET).remove([path]); throw e; }
        if (!res.ok) { toast.error(`Photo not posted: ${res.reason}`); return; }
        toast.success(res.status === "pending" ? "Posted — others will see it once the photo is reviewed" : "Posted!");
      } else {
        const { error } = await supabase.from("posts").insert({ user_id: profile.id, username: profile.username, caption: text, allow_comments: newAllowComments });
        if (error) throw new Error("Couldn't post. Please try again.");
        toast.success("Posted!");
      }
      setCaption("");
      setPhoto(null);
      setNewAllowComments(true);
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't post. Please try again.");
    } finally {
      setPosting(false);
    }
  }

  async function toggleAllowComments(p: Post) {
    if (!user || user.id !== p.user_id) return;
    const next = !p.allow_comments;
    await supabase.from("posts").update({ allow_comments: next }).eq("id", p.id);
    load();
    toast.success(next ? "Comments enabled" : "Comments disabled");
  }

  async function saveEdit(p: Post) {
    if (!user || user.id !== p.user_id) return;
    if (!editText.trim() && !p.image_url) return toast.error("Caption required");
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
    const items: Array<{ kind: "post"; data: Post } | { kind: "hype"; data: HypePost } | { kind: "profile"; data: FeedProfilePost }> = [];
    if (filter !== "drops") posts.forEach((p) => items.push({ kind: "post", data: p }));
    if (filter !== "drops") (profilePosts ?? []).forEach((p) => items.push({ kind: "profile", data: p }));
    if (filter !== "stories") {
      let h = hype;
      if (interests && interests.length > 0) {
        const matched = h.filter((x) => x.category && interests.includes(x.category));
        if (matched.length > 0) h = matched;
      }
      h.forEach((p) => items.push({ kind: "hype", data: p }));
    }
    items.sort((a, b) => new Date(b.data.created_at).getTime() - new Date(a.data.created_at).getTime());
    const visible = items.filter(item => {
      if (debouncedSearch && item.kind === 'hype') return false;
      const text = item.kind === 'hype' ? `${item.data.title} ${item.data.body}` : item.data.caption;
      if (!matchesFeedSearch(text, debouncedSearch)) return false;
      return view !== 'following' || (item.kind !== 'hype' && !!following.data?.includes(item.data.user_id));
    });
    if (view === 'relevant' && debouncedSearch) visible.sort((a, b) => {
      const score = (item: typeof a) => item.kind !== 'hype' && item.data.caption.toLowerCase().startsWith(debouncedSearch.toLowerCase()) ? 1 : 0;
      return score(b) - score(a);
    });
    return visible;
  }, [posts, hype, filter, interests, profilePosts, debouncedSearch, view, following.data]);
  const tags = [...new Set(posts.flatMap(p => hashtags(p.caption)))].slice(0, 8);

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

        <form className="mb-3 flex min-w-0 items-center gap-2" onSubmit={e => { e.preventDefault(); void nav({ to: '/feed', search: search.trim() ? { q: search.trim() } : {} }); }}>
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <Input aria-label="Search community posts" placeholder="Search posts or #hashtags" value={search} maxLength={200} onChange={e => setSearch(e.target.value)} />
          {search && <Button type="button" variant="ghost" size="icon" aria-label="Clear post search" onClick={() => { setSearch(''); void nav({ to: '/feed', search: {} }); }}><X /></Button>}
          <Button type="button" variant="outline" size="icon" aria-label="Refresh community posts" disabled={feed.isFetching} onClick={() => load()}><RefreshCw className={feed.isFetching ? 'animate-spin' : ''} /></Button>
        </form>
        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Feed views">
          {(['latest', 'following', 'relevant'] as const).map(v => <Button key={v} size="sm" variant={view === v ? 'default' : 'outline'} disabled={v === 'following' && !user} onClick={() => setView(v)}>{v === 'relevant' ? 'Most Relevant' : v === 'latest' ? 'Latest' : 'Following'}</Button>)}
        </div>
        {tags.length > 0 && <div className="mb-3 flex flex-wrap gap-2" aria-label="Post hashtags">{tags.map(tag => <Link key={tag} to="/feed" search={{ q: `#${tag}` }} className="text-xs font-semibold text-primary hover:underline">#{tag}</Link>)}</div>}

        <div className="sticky top-0 z-20 -mx-4 mb-3 flex gap-1.5 overflow-x-auto border-b border-border/60 bg-background/85 px-4 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/70">
          {(["all", "stories", "drops"] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)}
              className={`flex-shrink-0 rounded-full px-3 py-1.5 text-xs font-bold transition ${filter === f ? "bg-primary text-primary-foreground shadow-[var(--shadow-primary)]" : "bg-card/60 text-muted-foreground ring-1 ring-border/60 hover:bg-card hover:text-foreground"}`}>

              {f === "all" ? "All" : f === "stories" ? "Posts" : "🔥 Drops"}
            </button>
          ))}
        </div>

        <div id="feed-composer" className="mb-4 rounded-xl bg-card p-3">
          <textarea value={caption} onChange={(e) => setCaption(e.target.value)} placeholder={user ? (photo ? "Write a caption..." : "Share an update...") : "Sign in to post"} disabled={!user} rows={2} className="w-full resize-none rounded-lg bg-input px-3 py-2 text-sm outline-none disabled:opacity-50" />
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
            <div className="flex items-center gap-2">
              <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" data-testid="feed-photo-file" onChange={(e) => choosePhoto(e.target.files?.[0])} />
              <Button type="button" variant="outline" size="sm" disabled={!user || posting} onClick={() => photoInput.current?.click()}><ImagePlus />{photo ? "Change photo" : "Add photo"}</Button>
              <button onClick={post} disabled={!user || posting || (!caption.trim() && !photo)} className="rounded-lg bg-primary px-6 py-2 text-sm font-bold text-primary-foreground disabled:opacity-50">{posting ? "Posting…" : "Post"}</button>
            </div>
          </div>
          {photoUrl && (
            <div className="relative mt-3 w-fit">
              <img src={photoUrl} alt="Photo to post" className="max-h-56 rounded-lg object-contain" />
              <Button type="button" variant="secondary" size="icon" aria-label="Remove photo" disabled={posting} className="absolute right-1 top-1 h-7 w-7" onClick={() => setPhoto(null)}><X /></Button>
            </div>
          )}
        </div>

        {feed.isError && <div role="alert" className="py-6 text-sm text-destructive">Community posts couldn't load. <Button variant="link" onClick={() => load()}>Retry</Button></div>}
        {view === 'following' && following.isError && <p role="alert" className="text-sm text-destructive">Your following list couldn't load.</p>}
        {feed.isPending ? <p role="status" className="py-8 text-center text-sm text-muted-foreground">Loading posts…</p> : !feed.isError && merged.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">{search ? 'No matching posts. Try another keyword or hashtag.' : view === 'following' ? 'No posts from accounts you follow yet.' : 'No posts yet.'}</p>}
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
            if (item.kind === "profile") {
              const s = item.data;
              const note = s.mine ? PROFILE_AUDIENCE_NOTE[s.audience] : undefined;
              return (
                <div id={`profile-post-${s.id}`} key={"s-" + s.id} data-testid="feed-profile-post" className="relative rounded-xl bg-card p-3">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2"><SellerBadge sellerId={s.user_id} username={s.username} />{note && <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">{note}</span>}</div>
                    <Link to="/@{$username}" params={{ username: s.username }} hash={`post-${s.id}`} className="shrink-0 text-xs font-bold text-primary hover:underline">{s.mine ? "Edit on profile" : "View profile"}</Link>
                  </div>
                  {s.caption && <FeedCaption text={s.caption} />}
                  {s.media.length > 0 && <div className={`mt-2 grid gap-2 overflow-hidden rounded-lg ${s.media.length > 1 ? "sm:grid-cols-2" : ""}`}>{s.media.map((m) => <PersonalVisitorMedia key={m.id} id={m.id} kind={m.kind} viewer={user?.id} />)}</div>}
                  <p className="mt-2 text-[10px] text-muted-foreground">{new Date(s.created_at).toLocaleString()}</p>
                  <SocialEngagement source="personal" postId={s.id} allowComments={s.allow_comments} />
                </div>
              );
            }
            const p = item.data;
            const mine = user?.id === p.user_id;
            const isEditing = editingId === p.id;
            return (
              <div id={`post-${p.id}`} key={p.id} className="relative rounded-xl bg-card p-3">
                  <div className="flex items-center justify-between">
                  <div className="flex min-w-0 items-center gap-2"><SellerBadge sellerId={p.user_id} username={p.username} />{mine && p.moderation_status === "pending" && <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">In review · only you see this</span>}</div>
                  <div className="flex items-center gap-1">
                    <button onClick={() => openHistory(p)} className="rounded-full p-1 text-muted-foreground hover:bg-muted" title="History"><History className="h-3.5 w-3.5" /></button>
                    {mine && !isEditing && (
                      <>
                        <button aria-label={p.image_url ? "Edit caption" : "Edit post"} title={p.image_url ? "Edit caption" : "Edit post"} onClick={() => { setEditingId(p.id); setEditText(p.caption); setEditAllowComments(p.allow_comments); }} className="rounded-full p-1 text-muted-foreground hover:bg-muted"><Pencil className="h-3.5 w-3.5" /></button>
                        <button onClick={() => remove(p)} className="rounded-full p-1 text-muted-foreground hover:bg-muted"><Trash2 className="h-3.5 w-3.5" /></button>
                      </>
                    )}
                  </div>
                </div>
                {isEditing ? (
                  <div className="mt-1">
                    <textarea aria-label="Caption" value={editText} onChange={(e) => setEditText(e.target.value)} rows={2} className="w-full resize-none rounded-lg bg-input px-3 py-2 text-sm outline-none" />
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
                  <FeedCaption text={p.caption} />
                )}
                {p.image_url && <FeedPhotoItem key={p.image_url} src={p.image_url} caption={p.caption} />}
                <time dateTime={p.created_at} className="mt-2 block text-xs text-muted-foreground">{new Date(p.created_at).toLocaleString()}</time>
                {p.image_url && <PhotoHeart source="feed" postId={p.id} photoId={p.id} />}
                <SocialEngagement source="feed" postId={p.id} allowComments={p.allow_comments} />
                {mine && <Button variant="ghost" size="sm" onClick={() => toggleAllowComments(p)}>{p.allow_comments ? "Comments on" : "Comments off"}</Button>}

              </div>
            );
          })}
        </div>
        {feed.hasNextPage && <div className="mt-4 text-center"><Button variant="outline" disabled={feed.isFetchingNextPage} onClick={() => feed.fetchNextPage()}>{feed.isFetchingNextPage ? 'Loading…' : 'Load more posts'}</Button></div>}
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
