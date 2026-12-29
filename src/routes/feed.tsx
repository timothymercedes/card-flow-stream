import { StorageImage, StorageVideo } from '@/components/StorageMedia';
import { featuredFirst } from "@/lib/featuredPosts";
import { AutoLoadMore } from "@/components/AutoLoadMore";
import { discoveryAllowed } from "@/lib/discoveryPreferences";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useComposerDraft } from "@/hooks/useComposerDraft";
import { tx } from "@/lib/phase2Text";
import { isEmptyPostDraft, postDraftFields } from "@/lib/composerDrafts";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useAuthGate } from "@/hooks/useAuthGate";
import { SocialEngagement } from "@/components/SocialEngagement";
import { AppShell } from "@/components/AppShell";
import { Pencil, Trash2, History, X, Check, Sparkles, ImagePlus, Video, Newspaper, UserCheck, UserCircle, MessageCircle, Bookmark, Heart, Users, Radio, Hash, Compass, Settings, LifeBuoy, ScrollText } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { queueFeedPhoto, queueFeedVideo } from "@/lib/uploadTasks";
import { FEED_VIDEO_ACCEPT, feedVideoExtension, feedVideoFileProblem, feedVideoPath, isFeedVideoUrl } from "@/lib/feedVideo";
import { makeReelPoster } from "@/lib/reelPoster";
import { FEED_PHOTO_TYPES, feedPhotoFileProblem, feedPhotoPath } from "@/lib/feedPhoto";
import { toast } from "sonner";
import { StoryRail } from "@/components/StoryRail";
import { SellerBadge } from "@/components/SellerBadge";
import { LISTING_CATEGORIES, categoryEmoji, categoryLabel } from "@/lib/listingCategories";
import { useRealtimeChannel } from "@/lib/realtime";
import { Button } from '@/components/ui/button';
import { useQuery } from "@tanstack/react-query";
import { loadFeedProfilePosts } from "@/lib/feedProfilePosts.functions";
import { isReelPost } from "@/lib/reels";
import { saveOwnPost } from "@/lib/postEdit.functions";
import type { FeedProfilePost } from "@/lib/feedProfilePosts";
import { PersonalVisitorMedia } from "@/components/PersonalVisitorMedia";
import { useReposts } from "@/components/PostShare";
import { RepostItemView } from "@/components/RepostItem";
import type { RepostEntry } from "@/lib/postShare";
import { z } from 'zod';
import { zodValidator } from '@tanstack/zod-adapter';
import { useCommunityFeed } from '@/hooks/useCommunityFeed';
import { prioritizeFollowedItems } from '@/lib/feedOrdering';
import { hashtags, matchesFeedSearch } from '@/lib/communityFeed';
import { FeedCaption } from '@/components/FeedCaption';
import { FeedPhotoItem } from '@/components/FeedPhotoItem';
import { Input } from '@/components/ui/input';
import { RefreshCw, Search, Clapperboard, EyeOff, Store as StoreIcon } from 'lucide-react';
import { FollowingStores } from '@/components/FollowingStores';
import { isHiddenPost } from '@/lib/discoveryPreferences';
import { useHidePost } from '@/hooks/useHidePost';
import { LevelProgressCard } from '@/components/LevelProgressCard';
import { Panel, EmptyPanel, PostTime } from '@/components/PageKit';
import { FeedAuthorAvatar } from '@/components/FeedAuthorAvatar';
import { FollowSuggestion } from '@/components/FollowSuggestion';
import { ProfileFollowCounts } from '@/components/ProfileFollowCounts';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { listCommunities } from '@/lib/communities.functions';
import { PUBLIC_LIVE_STREAM_COLUMNS } from '@/lib/liveStreamAccess';
import { HomeVaultDiscovery } from '@/components/HomeVaultDiscovery';
import { VaultGroupCard } from "@/components/CompactAnnouncement";
import { CommunityActivityPreview } from '@/components/CommunityActivityPreview';
import { PbHubBadge } from '@/components/CompactAnnouncement';
import { useMerchandisePostMeta } from '@/hooks/usePbHubPosts';
import { pbHubCaption } from '@/lib/pbHubActivity';
import { groupVaultActivity, type CommunityActivityPost, type VaultActivityGroup } from '@/lib/communityActivity';
import { GifPicker, GifMessage } from '@/components/messaging/GifPicker';
import { gifMessage, isGifId } from '@/lib/gifs';
import { publishFeedGif } from '@/lib/feedGif.functions';

export const Route = createFileRoute("/feed")({ validateSearch: zodValidator(z.object({ q: z.string().max(200).optional() })), component: Feed, head: () => ({ meta: [{title:"Community Feed — PullBid Live"},{name:"description",content:"Posts, photos and conversations from the PullBid Live community."},{property:"og:title",content:"Community Feed — PullBid Live"},{property:"og:description",content:"Join conversations and share your collecting moments on PullBid Live."},{property:"og:type",content:"website"},{name:"twitter:card",content:"summary"}] }) });

type Post = { id: string; user_id: string; username: string; caption: string; image_url: string | null; created_at: string; allow_comments: boolean; moderation_status?: string } & CommunityActivityPost;
type Edit = { id: string; post_id: string; prev_caption: string | null; prev_image_url: string | null; action: string; edited_at: string };
const PROFILE_AUDIENCE_NOTE: Record<string, string> = { only_me: "Only you see this", followers: "Followers only", friends: "Close friends only" };
type HypePost = { id: string; title: string; body: string; category: string | null; image_url: string | null; created_at: string; source: string };

function Feed() {
  const { user, profile, loading: authLoading } = useAuth();
  // One private hide list shared with Reels; it changes only this member's own view.
  const { preferences, setHidden } = useHidePost();
  const { requireAuth } = useAuthGate();
  const nav = useNavigate();
  const { q = '' } = Route.useSearch();
  const [search, setSearch] = useState(q);
  const [debouncedSearch, setDebouncedSearch] = useState(q);
  const [view, setView] = useState<'latest' | 'following' | 'stores' | 'relevant' | 'mine'>('latest');
  useEffect(() => { setSearch(q); }, [q]);
  useEffect(() => { const timer = setTimeout(() => setDebouncedSearch(search), 250); return () => clearTimeout(timer); }, [search]);
  const following = useQuery({ queryKey: ['feed-following', user?.id], enabled: !!user,
    queryFn: async () => {
      const result = await supabase.from('follows').select('followee_id').eq('follower_id', user?.id ?? '').limit(1000);
      if (result.error) throw new Error('Following list unavailable.');
      return (result.data ?? []).map(row => row.followee_id);
    } });
  const feed = useCommunityFeed(user?.id, debouncedSearch, view === 'following' ? (following.data ?? []) : null, !authLoading);
  const posts = feed.posts;
  const { hub: hubPosts, sold: soldPosts } = useMerchandisePostMeta(feed.posts);
  // One compact announcement per member for their Public Vault activity; the other posts of that group are folded into it.
  const { vaultGroups, vaultFolded } = useMemo(() => {
    const groups = new Map<string, VaultActivityGroup<Post>>(), folded = new Set<string>();
    for (const g of groupVaultActivity(feed.posts)) if (g.type === "vault") { groups.set(g.group.anchor.id, g.group); g.group.posts.forEach((x) => { if (x.id !== g.group.anchor.id) folded.add(x.id); }); }
    return { vaultGroups: groups, vaultFolded: folded };
  }, [feed.posts]);
  const [hype, setHype] = useState<HypePost[]>([]);
  const [caption, setCaption] = useState("");
  const [gifId, setGifId] = useState<string | null>(null);
  const gifPostId = useRef<string | null>(null);
  const publishGif = useServerFn(publishFeedGif);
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
  // A regular video post. It stays a feed post; Reels are made on their own page.
  const [video, setVideo] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  // Posts made on personal profiles; the server decides which ones this viewer may see.
  const fetchProfilePosts = useServerFn(loadFeedProfilePosts);
  const saveOwn = useServerFn(saveOwnPost);
  const [savingId, setSavingId] = useState<string | null>(null);
  const profilePostsQuery = useQuery({ queryKey: ["feed-profile-posts", user?.id ?? "guest"], queryFn: () => fetchProfilePosts(), enabled: !authLoading, staleTime: 30_000, refetchInterval: 60_000 });
  const profilePosts = profilePostsQuery.data?.posts;

  useEffect(() => {
    if (!photo) { setPhotoUrl(null); return; }
    const url = URL.createObjectURL(photo);
    setPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  useEffect(() => {
    if (!video) { setVideoUrl(null); return; }
    const url = URL.createObjectURL(video);
    setVideoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [video]);

  // The unfinished post is kept on this device and brought back when the member returns.
  const draftFile = video ?? photo;
  const draftFiles = useMemo(() => (draftFile ? [{ name: draftFile.name, type: draftFile.type, blob: draftFile as Blob }] : []), [draftFile]);
  const postDraft = useComposerDraft("post", user?.id, { fields: { caption, allowComments: newAllowComments, gifId }, files: draftFiles, empty: isEmptyPostDraft(caption, draftFiles) && !gifId }, (draft) => {
    const saved = postDraftFields(draft.fields);
    setCaption(saved.caption); setNewAllowComments(saved.allowComments);
    const keptGif = draft.fields['gifId'];
    if (typeof keptGif === 'string' && isGifId(keptGif)) setGifId(keptGif);
    const kept = draft.files[0];
    if (kept) {
      const file = new File([kept.blob], kept.name, { type: kept.type });
      if (kept.type.startsWith("video/") && !feedVideoFileProblem(file)) { setPhoto(null); setVideo(file); }
      else if (kept.type.startsWith("image/") && !feedPhotoFileProblem(file)) { setVideo(null); setPhoto(file); }
    }
  });
  function discardDraft() { setCaption(""); setPhoto(null); setVideo(null); setGifId(null); gifPostId.current = null; setNewAllowComments(true); void postDraft.clear(); }

  function choosePhoto(file: File | undefined) {
    if (photoInput.current) photoInput.current.value = "";
    if (!file) return;
    const problem = feedPhotoFileProblem(file);
    if (problem) { toast.error(problem); return; }
    setVideo(null);
    setGifId(null);
    setPhoto(file);
  }

  function chooseVideo(file: File | undefined) {
    if (videoInput.current) videoInput.current.value = "";
    if (!file) return;
    const problem = feedVideoFileProblem(file);
    if (problem) { toast.error(problem); return; }
    setPhoto(null);
    setGifId(null);
    setVideo(file);
  }

  async function loadHype() {
    const { data: hs } = await supabase.from('ai_hype_posts').select('*').order('created_at', { ascending: false }).limit(20);
    setHype((hs as HypePost[]) || []);
  }
  async function load() {
    window.dispatchEvent(new Event('community-posts-changed'));
    void profilePostsQuery.refetch();
    await loadHype();
  }

  // Opening the page reads each list once; `load` is the full refresh used after a change.
  useEffect(() => { void loadHype(); }, []);
  useRealtimeChannel({ name: "feed-all" }, (ch) => ch
    .on("postgres_changes" as any, { event: "*", schema: "public", table: "ai_hype_posts" } as any, () => load()));

  useEffect(() => {
    if (!user) { setIsAdmin(false); return; }
    supabase.rpc("has_role", { _user_id: user.id, _role: "admin" } as any)
      .then(({ data }) => setIsAdmin(!!data));
  }, [user?.id]);

  async function post() {
    if (!requireAuth("post to the feed")) return;
    if (!profile || posting) return;
    const text = caption.trim();
    if (!text && !photo && !video && !gifId) return;
    setPosting(true);
    try {
      if (gifId) {
        gifPostId.current ??= crypto.randomUUID();
        await publishGif({ data: { id: gifPostId.current, gifId, caption: text, allowComments: newAllowComments } });
        toast.success('Posted!');
      } else if (video) {
        const extension = feedVideoExtension(video.type);
        if (!extension) throw new Error("Choose an MP4, MOV or WebM video.");
        const path = feedVideoPath(profile.id, crypto.randomUUID(), extension);
        // One small preview frame is made here for the automatic content check; the video itself uploads in the background.
        const frame = await makeReelPoster(video).catch(() => null);
        queueFeedVideo({ userId: profile.id, video, poster: frame?.blob ?? null, path, caption: text, allowComments: newAllowComments });
        toast.message("Your video is uploading. You can keep browsing — we'll tell you when it's posted.");
      } else if (photo) {
        const extension = FEED_PHOTO_TYPES[photo.type];
        if (!extension) throw new Error("Choose a JPG, PNG or WebP photo.");
        const path = feedPhotoPath(profile.id, crypto.randomUUID(), extension);
        // The photo uploads and posts in the background, so the member can leave this page meanwhile.
        queueFeedPhoto({ userId: profile.id, photo, path, caption: text, allowComments: newAllowComments });
        toast.message("Your photo is uploading. You can keep browsing — we'll tell you when it's posted.");
      } else {
        const { error } = await supabase.from("posts").insert({ user_id: profile.id, username: profile.username, caption: text, allow_comments: newAllowComments });
        if (error) throw new Error("Couldn't post. Please try again.");
        toast.success("Posted!");
      }
      setCaption("");
      setPhoto(null);
      setVideo(null);
      setGifId(null);
      gifPostId.current = null;
      setNewAllowComments(true);
      void postDraft.clear();
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't post. Please try again.");
    } finally {
      setPosting(false);
    }
  }

  async function toggleAllowComments(p: Post) {
    if (!user || user.id !== p.user_id || savingId) return;
    const next = !p.allow_comments;
    setSavingId(p.id);
    try {
      await saveOwn({ data: { source: "feed", id: p.id, allowComments: next } });
      toast.success(next ? "Comments enabled" : "Comments disabled");
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Your change could not be saved. Please try again."); }
    finally { setSavingId(null); }
  }

  // One request saves the edit and confirms it; the editor stays open with the text if it fails.
  async function saveEdit(p: Post) {
    if (!user || user.id !== p.user_id || savingId) return;
    if (!editText.trim() && !p.image_url) return toast.error("Caption required");
    setSavingId(p.id);
    try {
      await saveOwn({ data: { source: "feed", id: p.id, caption: editText, allowComments: editAllowComments } });
      setEditingId(null);
      toast.success("Changes saved");
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Your change could not be saved. Please try again."); }
    finally { setSavingId(null); }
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

  const reposts = useReposts(user?.id);
  // Personalized merge: interleave posts + AI hype, filter by user interests if any
  const interests = preferences.enabled ? profile?.interests as string[] | undefined : undefined;
  const merged = useMemo(() => {
    const items: Array<{ kind: "post"; data: Post } | { kind: "hype"; data: HypePost } | { kind: "profile"; data: FeedProfilePost } | { kind: "repost"; data: { created_at: string; user_id: string; caption: string; entry: RepostEntry } }> = [];
    if (filter !== "drops") (reposts.data?.items ?? []).forEach((entry) => items.push({ kind: "repost", data: { created_at: entry.createdAt, user_id: entry.reposterId, caption: entry.card.available ? entry.card.caption : "", entry } }));
    if (filter !== "drops") posts.forEach((p) => { if (!vaultFolded.has(p.id)) items.push({ kind: "post", data: p }); });
    if (filter !== "drops") (profilePosts ?? []).forEach((p) => { if (!isReelPost(p)) items.push({ kind: "profile", data: p }); });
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
      if (view !== "mine" && !discoveryAllowed(preferences, text, item.kind === "hype" ? [item.data.category] : [], !!debouncedSearch.trim())) return false;
      if (view !== "mine" && !debouncedSearch.trim() && (item.kind === "post" || item.kind === "profile") && isHiddenPost(preferences, item.data.id)) return false;
      // A repost of a post this member hid stays hidden too, unless it is their own repost.
      if (view !== "mine" && !debouncedSearch.trim() && item.kind === "repost" && !item.data.entry.mine && isHiddenPost(preferences, item.data.entry.postId)) return false;
      if (view === 'mine') return item.kind !== 'hype' && item.data.user_id === user?.id;
      return view !== 'following' || (item.kind !== 'hype' && !!following.data?.includes(item.data.user_id));
    });
    // The Owner's featured post leads the Feed while its time runs; a search shows results in their own order.
    const lead = <T extends (typeof visible)[number]>(list: T[]) => debouncedSearch ? list : featuredFirst(list, item => item.kind === 'profile' || item.kind === 'post' ? item.data.id : null, Date.now());
    if (view === 'latest' && !debouncedSearch && following.data?.length) {
      return lead(prioritizeFollowedItems(visible, following.data, item => item.kind === 'hype' ? '' : item.data.user_id));
    }
    if (view === 'relevant' && debouncedSearch) visible.sort((a, b) => {
      const score = (item: typeof a) => item.kind !== 'hype' && item.data.caption.toLowerCase().startsWith(debouncedSearch.toLowerCase()) ? 1 : 0;
      return score(b) - score(a);
    });
    return lead(visible);
  }, [posts, vaultFolded, hype, filter, interests, profilePosts, debouncedSearch, view, following.data, user?.id, reposts.data, preferences]);
  // Side panels: built only from posts this viewer can already see and from public shows and communities.
  const tagCounts = new Map<string, number>();
  for (const text of [...posts.map(p => p.caption), ...(profilePosts ?? []).map(p => p.caption)]) for (const tag of hashtags(text ?? '')) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
  const tags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8);
  const creators = [...new Map([...posts, ...(profilePosts ?? [])].filter(p => p.user_id !== user?.id && p.username && !following.data?.includes(p.user_id)).map(p => [p.user_id, p.username] as const)).entries()].slice(0, 5);
  const fetchCommunities = useServerFn(listCommunities);
  const communities = useQuery({ queryKey: ['communities'], queryFn: () => fetchCommunities(), staleTime: 300_000 });
  const liveNow = useQuery({ queryKey: ['feed-live-now'], staleTime: 30_000, refetchInterval: 60_000, queryFn: async () => {
    const result = await supabase.from('live_streams').select(PUBLIC_LIVE_STREAM_COLUMNS as '*').eq('status', 'live').eq('is_demo', false).eq('is_private', false).order('created_at', { ascending: false }).limit(3);
    if (result.error) throw new Error('Live shows unavailable.');
    return result.data ?? [];
  } });
  const counts = useQuery({ queryKey: ['feed-follow-counts', user?.id], enabled: !!user, staleTime: 60_000, queryFn: async () => {
    const [followers, followingCount] = await Promise.all([
      supabase.from('follows').select('follower_id', { count: 'exact', head: true }).eq('followee_id', user?.id ?? ''),
      supabase.from('follows').select('followee_id', { count: 'exact', head: true }).eq('follower_id', user?.id ?? ''),
    ]);
    return { followers: followers.error ? null : followers.count, following: followingCount.error ? null : followingCount.count };
  } });
  const [discoverOpen, setDiscoverOpen] = useState(false);
  // Unread store activity for the Following Stores tab; it clears when the tab is opened.
  const storeUnread = useQuery({ queryKey: ['following-stores-unread', user?.id], enabled: !!user, staleTime: 60_000, refetchInterval: 120_000, queryFn: async () => {
    const { data, error } = await supabase.rpc('following_stores_unread');
    return error ? 0 : Number(data ?? 0);
  } });
  const unreadStores = view === 'stores' ? 0 : (storeUnread.data ?? 0);
  const storeBadge = (key: string) => key === 'stores' && unreadStores > 0 ? <span data-testid="stores-unread" aria-label={`${unreadStores} new`} className="ml-auto inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-black leading-5 text-primary-foreground">{unreadStores > 99 ? '99+' : unreadStores}</span> : null;
  const navItems = [
    { key: 'latest', label: 'Feed', icon: Newspaper, needsUser: false },
    { key: 'following', label: 'Following', icon: UserCheck, needsUser: true },
    { key: 'stores', label: 'Following Stores', icon: StoreIcon, needsUser: true },
    { key: 'mine', label: 'My Posts', icon: UserCircle, needsUser: true },
  ] as const;
  const navLinks = [
    { to: '/messages', label: 'Messages', icon: MessageCircle },
    { to: '/stories', label: 'Stories', icon: Sparkles },
    { to: '/reels', label: 'Reels', icon: Clapperboard },
    { to: '/bookmarks', label: 'Saved Shows', icon: Bookmark },
    { to: '/favorites', label: 'Saved Items', icon: Heart },
    { to: '/communities', label: 'Community', icon: Users },
  ] as const;
  const discovery = (
    <div className="space-y-4">
      <Panel padded={false}>
        <div aria-hidden="true" className="h-16 rounded-t-2xl bg-linear-to-r from-primary/30 via-highlight/20 to-card" />
        {user && profile ? (
          <div className="px-4 pb-4 text-center">
            <span className="mx-auto -mt-8 block h-16 w-16 overflow-hidden rounded-full border-4 border-card bg-muted">
              {profile.avatar_url ? <StorageImage src={profile.avatar_url} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-xl font-black">{profile.username?.[0]?.toUpperCase()}</span>}
            </span>
            <Link to="/@{$username}" params={{ username: profile.username }} className="mt-2 block truncate text-sm font-bold hover:text-primary">@{profile.username}</Link>
            <ProfileFollowCounts userId={user.id} followers={counts.data?.followers} following={counts.data?.following} layout="card" />
            <Button asChild variant="outline" size="sm" className="mt-3 w-full"><Link to="/@{$username}" params={{ username: profile.username }}>View my profile</Link></Button>
          </div>
        ) : (
          <div className="px-4 pb-4 pt-3 text-center">
            <p className="text-sm font-bold">Join the conversation</p>
            <p className="mt-1 text-xs text-muted-foreground">Sign in to post, follow collectors and react.</p>
            <Button asChild size="sm" className="mt-3 w-full"><Link to="/auth" search={{ returnTo: '/feed' }}>Sign In</Link></Button>
          </div>
        )}
      </Panel>
      {user && <LevelProgressCard />}
      <Panel title="Suggested Creators" padded={false}>
        {creators.length === 0 ? <p className="px-4 py-4 text-xs text-muted-foreground">Members who post will be suggested here.</p> : (
          <ul className="divide-y divide-border/60">
            {creators.map(([id, name]) => (
              <li key={id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5">
                <FeedAuthorAvatar userId={id} username={name} />
                <Link to="/@{$username}" params={{ username: name }} className="truncate text-sm font-semibold hover:text-primary">@{name}</Link>
                <FollowSuggestion userId={id} />
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel title="Trending Hashtags">
        {tags.length === 0 ? <p className="text-xs text-muted-foreground">No hashtags in recent posts yet.</p> : (
          <ul className="space-y-1" aria-label="Post hashtags">
            {tags.map(([tag, count]) => (
              <li key={tag}><Link to="/feed" search={{ q: `#${tag}` }} onClick={() => setDiscoverOpen(false)} className="grid min-h-11 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-2 text-sm hover:bg-muted/60 lg:min-h-9">
                <Hash className="h-4 w-4 text-primary" /><span className="truncate font-semibold">{tag}</span><span className="text-xs tabular-nums text-muted-foreground">{count} {count === 1 ? 'post' : 'posts'}</span>
              </Link></li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel title={<span className="inline-flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-live live-pulse" />Live Now</span>} action={<Link to="/live" className="text-xs font-bold text-primary hover:underline">See All</Link>} padded={false}>
        {liveNow.isPending ? <p role="status" className="px-4 py-4 text-xs text-muted-foreground">Checking live shows…</p> : liveNow.isError ? <p role="alert" className="px-4 py-4 text-xs text-destructive">Live shows are unavailable.</p> : liveNow.data.length === 0 ? (
          <div className="px-4 py-4 text-xs text-muted-foreground">No one is live right now. <Link to="/shows" className="font-bold text-primary hover:underline">Upcoming shows</Link></div>
        ) : (
          <ul className="divide-y divide-border/60">
            {liveNow.data.map((s: any) => (
              <li key={s.id}><Link to="/live/$id" params={{ id: s.id }} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 px-4 py-2.5 hover:bg-muted/50">
                <span className="relative block h-12 w-12 overflow-hidden rounded-lg bg-muted">{s.thumbnail_url ? <StorageImage src={s.thumbnail_url} alt="" loading="lazy" className="h-full w-full object-cover" /> : <Radio className="m-3.5 h-5 w-5 text-live" />}</span>
                <span className="min-w-0"><span className="block truncate text-sm font-semibold">{s.title}</span><span className="text-[11px] font-bold uppercase text-live">{s.stream_type === 'show_off' ? 'Flex Live' : 'Live Auction'}</span></span>
              </Link></li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel title="Community Channels" action={<Link to="/communities" className="text-xs font-bold text-primary hover:underline">See All</Link>} padded={false}>
        {communities.isPending ? <p role="status" className="px-4 py-4 text-xs text-muted-foreground">Loading communities…</p> : communities.isError ? <p role="alert" className="px-4 py-4 text-xs text-destructive">Communities are unavailable.</p> : communities.data.length === 0 ? <p className="px-4 py-4 text-xs text-muted-foreground">No communities yet.</p> : (
          <ul className="divide-y divide-border/60">
            {communities.data.slice(0, 5).map(c => (
              <li key={c.id}><Link to="/communities/$slug" params={{ slug: c.slug }} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 px-4 py-2.5 hover:bg-muted/50">
                <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted text-lg">{c.emoji || '👥'}</span>
                <span className="min-w-0"><span className="block truncate text-sm font-semibold">{c.name}</span><span className="text-[11px] text-muted-foreground">{c.member_count ?? 0} {c.member_count === 1 ? 'member' : 'members'}</span></span>
              </Link></li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );

  return (
    <AppShell>
      <div className="mx-auto grid w-full max-w-7xl gap-5 px-3 py-4 sm:px-4 md:grid-cols-[13rem_minmax(0,1fr)] xl:grid-cols-[14rem_minmax(0,1fr)_19rem] lg:py-6">
        {/* Left: community menu (a scrolling row of pills on phones) */}
        <nav aria-label="Community" className="min-w-0 md:sticky md:top-[calc(var(--app-header-h,5rem)_+_0.75rem)] md:self-start">
          <div className="pb-panel hidden p-2 md:block">
            <p className="px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Community</p>
            {navItems.map(item => (
              <button key={item.key} type="button" aria-pressed={view === item.key} disabled={item.needsUser && !user} onClick={() => setView(item.key)} className="pb-nav-item w-full disabled:opacity-50"><item.icon className="h-4 w-4 shrink-0" />{item.label}{storeBadge(item.key)}</button>
            ))}
            {navLinks.map(item => <Link key={item.to} to={item.to} className="pb-nav-item"><item.icon className="h-4 w-4 shrink-0" />{item.label}</Link>)}
            <p className="mt-2 border-t border-border/60 px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">More</p>
            <Link to="/settings" className="pb-nav-item"><Settings className="h-4 w-4 shrink-0" />Settings</Link>
            <Link to="/support" className="pb-nav-item"><LifeBuoy className="h-4 w-4 shrink-0" />Help &amp; Support</Link>
            <Link to="/legal/community-guidelines" className="pb-nav-item"><ScrollText className="h-4 w-4 shrink-0" />Guidelines</Link>
          </div>
          <div className="no-scrollbar -mx-3 flex gap-2 overflow-x-auto px-3 md:hidden">
            {navItems.map(item => (
              <button key={item.key} type="button" aria-pressed={view === item.key} disabled={item.needsUser && !user} onClick={() => setView(item.key)} className="pb-chip"><item.icon className="h-4 w-4" />{item.label}{storeBadge(item.key)}</button>
            ))}
            {navLinks.map(item => <Link key={item.to} to={item.to} className="pb-chip"><item.icon className="h-4 w-4" />{item.label}</Link>)}
          </div>
        </nav>

        {/* Centre: stories, composer, search, filters and the timeline */}
        <div className="min-w-0 space-y-4">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
            <div className="min-w-0">
              <h1 className="text-2xl font-black tracking-tight">Community Feed</h1>
              <p className="text-xs text-muted-foreground">Posts, drops and collector talk from the PullBid Live community</p>
            </div>
            <div className="flex items-center gap-2">
              {isAdmin && (
                <button onClick={generateHype} disabled={generating}
                  className="inline-flex min-h-11 items-center gap-1 rounded-full bg-primary/15 px-3 text-xs font-bold text-primary ring-1 ring-primary/30 disabled:opacity-50 lg:min-h-9">
                  <Sparkles className="h-3.5 w-3.5" /> {generating ? "..." : "AI Hype"}
                </button>
              )}
              <Sheet open={discoverOpen} onOpenChange={setDiscoverOpen}>
                <SheetTrigger asChild><Button variant="outline" size="sm" className="min-h-11 xl:hidden"><Compass />Discover</Button></SheetTrigger>
                <SheetContent side="right" className="w-[92vw] max-w-sm overflow-y-auto overscroll-contain pb-[max(1.5rem,env(safe-area-inset-bottom))]">
                  <SheetHeader><SheetTitle>Discover</SheetTitle></SheetHeader>
                  <div className="px-4">{discoverOpen && discovery}</div>
                </SheetContent>
              </Sheet>
            </div>
          </div>

          <section aria-label="Stories" className="pb-panel p-3 sm:p-4"><StoryRail variant="cards" /></section>

          {view === 'stores' && user && <FollowingStores userId={user.id} />}
          {/* The general feed and personal Following stay mounted but hidden while Following Stores is open, so drafts are kept. */}
          <div className={view === 'stores' && user ? 'hidden' : 'space-y-4'}>

          <div id="feed-composer" className="pb-panel scroll-mt-24 p-3 sm:p-4">
            <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
              <span aria-hidden="true" className="mt-1 block h-10 w-10 overflow-hidden rounded-full bg-muted">
                {profile?.avatar_url ? <StorageImage src={profile.avatar_url} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-sm font-black">{profile?.username?.[0]?.toUpperCase() ?? <UserCircle className="h-5 w-5 text-muted-foreground" />}</span>}
              </span>
              <textarea aria-label="Write a post" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder={user ? (photo || video ? "Write a caption..." : "Share an update with the community...") : "Sign in to post"} disabled={!user} rows={2} className="w-full resize-none border-0 border-b border-border bg-transparent px-1 py-2 text-sm outline-hidden transition-colors focus:border-primary disabled:opacity-50" />
            </div>
            {user && (!isEmptyPostDraft(caption, draftFiles) || gifId) && (
              <p role="status" data-testid="post-draft-status" className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground sm:ml-13">
                <span>{postDraft.state === "failed" ? tx("This draft could not be saved on this device. Keep this page open until you post.") : postDraft.state === "saved" ? (postDraft.restored ? tx("Draft restored from this device") : tx("Draft saved on this device")) : tx("Saving draft…")}</span>
                <button type="button" onClick={discardDraft} disabled={posting} className="font-semibold text-foreground underline underline-offset-2">{tx("Discard draft")}</button>
              </p>
            )}
            {photoUrl && (
              <div className="relative mt-3 w-fit sm:ml-13">
                <StorageImage src={photoUrl} alt="Photo to post" className="max-h-56 rounded-xl object-contain" />
                <Button type="button" variant="secondary" size="icon" aria-label="Remove photo" disabled={posting} className="absolute right-1 top-1 h-9 w-9" onClick={() => setPhoto(null)}><X /></Button>
              </div>
            )}
            {gifId && <div className="relative mt-3 w-fit sm:ml-13"><GifMessage content={gifMessage(gifId)} /><Button variant="secondary" size="icon" aria-label="Remove GIF" disabled={posting} className="absolute right-1 top-1" onClick={() => { setGifId(null); gifPostId.current = null; }}><X /></Button></div>}
            {videoUrl && (
              <div className="relative mt-3 w-full max-w-md sm:ml-13">
                <StorageVideo src={videoUrl} controls playsInline preload="metadata" aria-label="Video to post" className="pb-video" />
                <Button type="button" variant="secondary" size="icon" aria-label="Remove video" disabled={posting} className="absolute right-1 top-1 h-9 w-9" onClick={() => setVideo(null)}><X /></Button>
                <p className="mt-1 text-[11px] text-muted-foreground">Posts as a regular video in the feed. For a full-screen vertical video, use Reels.</p>
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <input ref={videoInput} type="file" accept={FEED_VIDEO_ACCEPT} className="hidden" data-testid="feed-video-file" onChange={(e) => chooseVideo(e.target.files?.[0])} />
                <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" data-testid="feed-photo-file" onChange={(e) => choosePhoto(e.target.files?.[0])} />
                <Button type="button" variant="outline" size="sm" className="min-h-11 lg:min-h-9" disabled={!user || posting} onClick={() => photoInput.current?.click()}><ImagePlus />{photo ? "Change photo" : "Add photo"}</Button>
                <Button type="button" variant="outline" size="sm" className="min-h-11 lg:min-h-9" disabled={!user || posting} onClick={() => videoInput.current?.click()}><Video />{video ? "Change video" : "Add video"}</Button>
                <GifPicker disabled={!user || posting} onSend={id => { setGifId(id); gifPostId.current = null; setPhoto(null); setVideo(null); }} />
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-muted-foreground lg:min-h-9">
                  <input
                    type="checkbox"
                    checked={newAllowComments}
                    onChange={(e) => setNewAllowComments(e.target.checked)}
                    className="h-4 w-4 rounded accent-primary"
                  />
                  Allow comments
                </label>
              </div>
              <Button onClick={post} disabled={!user || !profile || posting || (!caption.trim() && !photo && !video && !gifId)} className="min-h-11 px-7">{posting ? "Posting…" : "Post"}</Button>
            </div>
          </div>

          <div className="pb-panel space-y-3 p-3 sm:p-4">
            <form className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2" onSubmit={e => { e.preventDefault(); void nav({ to: '/feed', search: search.trim() ? { q: search.trim() } : {} }); }}>
              <div className="relative min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input aria-label="Search community posts" placeholder="Search posts or #hashtags" value={search} maxLength={200} onChange={e => setSearch(e.target.value)} className="h-11 rounded-full pl-9" />
              </div>
              {search ? <Button type="button" variant="ghost" size="icon" className="h-11 w-11" aria-label="Clear post search" onClick={() => { setSearch(''); void nav({ to: '/feed', search: {} }); }}><X /></Button> : <span />}
              <Button type="button" variant="outline" size="icon" className="h-11 w-11 rounded-full" aria-label="Refresh community posts" disabled={feed.isFetching} onClick={() => load()}><RefreshCw className={feed.isFetching ? 'animate-spin' : ''} /></Button>
            </form>
            <div className="no-scrollbar -mx-1 flex items-center gap-2 overflow-x-auto px-1">
              <div className="flex gap-2" role="group" aria-label="Feed views">
                {(['latest', 'following', 'relevant'] as const).map(v => <button key={v} type="button" aria-pressed={view === v} className="pb-chip" disabled={v === 'following' && !user} onClick={() => setView(v)}>{v === 'relevant' ? 'Most Relevant' : v === 'latest' ? 'Latest' : 'Following'}</button>)}
              </div>
              <span aria-hidden="true" className="h-6 w-px shrink-0 bg-border" />
              <div className="flex gap-2" role="group" aria-label="Post types">
                {(["all", "stories", "drops"] as const).map((f) => (
                  <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className="pb-chip">
                    {f === "all" ? "All" : f === "stories" ? "Posts" : "🔥 Drops"}
                  </button>
                ))}
              </div>
            </div>
          </div>

        {feed.isError && <div role="alert" className="py-6 text-sm text-destructive">Community posts couldn't load. <Button variant="link" onClick={() => load()}>Retry</Button></div>}
        {view === 'following' && following.isError && <p role="alert" className="text-sm text-destructive">Your following list couldn't load.</p>}
        {feed.isPending ? <EmptyPanel role="status" compact>Loading posts…</EmptyPanel> : !feed.isError && merged.length === 0 && <EmptyPanel icon={Newspaper} title={search ? 'No matching posts' : view === 'following' ? 'Nothing from people you follow yet' : view === 'mine' ? 'You have not posted yet' : 'No posts yet'}>{search ? 'Try another keyword or hashtag.' : view === 'following' ? 'Follow collectors and their posts will appear here.' : 'Share the first update with the community.'}</EmptyPanel>}
        <div className="space-y-4">
          {merged.map((item) => {
            if (item.kind === "hype") {
              const h = item.data;
              return (
                <div key={"h-" + h.id} data-testid="feed-drop-alert" className="relative overflow-hidden rounded-2xl border border-highlight/45 bg-linear-to-br from-highlight/15 via-card to-primary/10 p-4 shadow-(--shadow-card)">
                  <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-linear-to-b from-highlight to-primary" />
                  <div className="mb-2 flex items-center justify-between">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-highlight/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-highlight ring-1 ring-highlight/30">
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
                  <p className="mt-2"><PostTime iso={h.created_at} /></p>
                </div>
              );
            }
            if (item.kind === "repost") return <RepostItemView key={"r-" + item.data.entry.id} entry={item.data.entry} />;
            if (item.kind === "profile") {
              const s = item.data;
              const note = s.mine ? PROFILE_AUDIENCE_NOTE[s.audience] : undefined;
              return (
                <div id={`profile-post-${s.id}`} key={"s-" + s.id} data-testid="feed-profile-post" className="pb-panel relative p-4">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2"><SellerBadge sellerId={s.user_id} username={s.username} /><PostTime iso={s.created_at} />{note && <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">{note}</span>}</div>
                    <span className="flex shrink-0 items-center gap-1">{user && !s.mine && <button type="button" onClick={() => setHidden(s.id, true)} aria-label={tx("Hide this post")} title={tx("Hide this post")} className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"><EyeOff className="h-3.5 w-3.5" /></button>}<Link to="/@{$username}" params={{ username: s.username }} hash={`post-${s.id}`} className="shrink-0 text-xs font-bold text-primary hover:underline">{s.mine ? "Edit on profile" : "View profile"}</Link></span>
                  </div>
                  {s.caption && <FeedCaption text={s.caption} />}
                  {s.media.length > 0 && <div className={`mt-2 grid gap-2 overflow-hidden rounded-lg ${s.media.length > 1 ? "sm:grid-cols-2" : ""}`}>{s.media.map((m) => <PersonalVisitorMedia key={m.id} id={m.id} kind={m.kind} viewer={user?.id} post={{ username: s.username, userId: s.user_id, date: s.created_at, caption: s.caption, engagement: { source: 'personal', postId: s.id, photoId: m.id, allowComments: s.allow_comments } }} />)}</div>}
                  <SocialEngagement source="personal" postId={s.id} allowComments={s.allow_comments} />
                </div>
              );
            }
            const p = item.data;
            const vaultGroup = vaultGroups.get(p.id);
            if (vaultGroup) return <div id={`post-${p.id}`} key={p.id} data-testid="feed-post" className="scroll-mt-24"><VaultGroupCard group={vaultGroup} /></div>;
            const mine = user?.id === p.user_id;
            const isEditing = editingId === p.id;
            const isHub = !!p.activity_source_id && hubPosts.has(p.activity_source_id);
            const isSold = !!p.activity_source_id && soldPosts.has(p.activity_source_id);
            return (
              <div id={`post-${p.id}`} key={p.id} data-testid="feed-post" className="pb-panel relative scroll-mt-24 p-4">
                  <div className="flex items-center justify-between">
                  <div className="flex min-w-0 flex-wrap items-center gap-2"><SellerBadge sellerId={p.user_id} username={p.username} /><PostTime iso={p.created_at} />{p.activity_kind && (isHub ? <PbHubBadge /> : <span className="shrink-0 rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-bold text-gold ring-1 ring-gold/25">Automatic activity</span>)}{mine && p.moderation_status === "pending" && <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">In review · only you see this</span>}</div>
                  <div className="flex items-center gap-1">
                    {user && !mine && <button type="button" onClick={() => setHidden(p.id, true)} aria-label={tx("Hide this post")} title={tx("Hide this post")} className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"><EyeOff className="h-3.5 w-3.5" /></button>}
                    <button onClick={() => openHistory(p)} aria-label="Post history" className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted" title="History"><History className="h-3.5 w-3.5" /></button>
                    {mine && !isEditing && (
                      <>
                        <button aria-label={p.image_url ? "Edit caption" : "Edit post"} title={p.image_url ? "Edit caption" : "Edit post"} onClick={() => { setEditingId(p.id); setEditText(p.caption); setEditAllowComments(p.allow_comments); }} className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"><Pencil className="h-3.5 w-3.5" /></button>
                        <button aria-label="Delete post" onClick={() => remove(p)} className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"><Trash2 className="h-3.5 w-3.5" /></button>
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
                      <button onClick={() => saveEdit(p)} disabled={savingId === p.id} className="flex min-h-11 flex-1 items-center justify-center gap-1 rounded-lg bg-primary py-1.5 text-xs font-bold text-primary-foreground disabled:opacity-60"><Check className="h-3 w-3" /> {savingId === p.id ? "Saving…" : "Save"}</button>
                      <button aria-label="Cancel editing" disabled={savingId === p.id} onClick={() => setEditingId(null)} className="min-h-11 rounded-lg bg-muted px-3 py-1.5 text-xs"><X className="h-3 w-3" /></button>
                    </div>
                  </div>
                ) : (
                  <FeedCaption text={isHub ? pbHubCaption(p.caption) : p.caption} />
                )}
                {p.activity_kind ? <CommunityActivityPreview post={p} hub={isHub} sold={isSold} /> : p.image_url ? <FeedPhotoItem key={p.image_url} src={p.image_url} caption={p.caption} post={{ username: p.username, userId: p.user_id, date: p.created_at, caption: isHub ? pbHubCaption(p.caption) : p.caption, engagement: { source: 'feed', postId: p.id, photoId: p.id, allowComments: p.allow_comments } }} /> : null}
                <SocialEngagement source="feed" postId={p.id} allowComments={p.allow_comments} />
                {mine && <Button variant="ghost" size="sm" disabled={savingId === p.id} onClick={() => toggleAllowComments(p)}>{p.allow_comments ? "Comments on" : "Comments off"}</Button>}

              </div>
            );
          })}
        </div>
        <AutoLoadMore hasMore={!!feed.hasNextPage} loading={feed.isFetchingNextPage} onLoad={() => feed.fetchNextPage()} label="Loading more posts…" />
          </div>
        </div>

        {/* Right: discovery panels (inside the Discover drawer on smaller screens) */}
        <aside aria-label="Discover" className="hidden min-w-0 xl:block">{discovery}</aside>
      </div>

      {/* Public Vault activity lives with the community now that Home is limited to six sections. */}
      <HomeVaultDiscovery viewerId={user?.id ?? null} />

      {historyFor && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center" onClick={() => setHistoryFor(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md pb-panel p-4">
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
