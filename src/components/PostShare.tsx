import { StorageImage } from '@/components/StorageMedia';
import { PostTime } from "@/components/PageKit";
import { SendToGroup } from "@/components/messaging/SendToGroup";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { useEffect, useMemo, useRef, useState } from "react";
import { isFeedVideoUrl } from "@/lib/feedVideo";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, ImageIcon, Loader2, Mail, MessageCircle, MessageSquareText, Repeat2, RotateCcw, Search, Send, Share2, X, ArrowLeft, Play, Users } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useReturnTo } from "@/hooks/useReturnTo";
import { Button } from "@/components/ui/button";
import { applyRepostChoice, parseSharedPostLink, postShareUrl, shareExcerpt, shareKind, sharedPostMessage, type RepostEntry, type ShareSource, type SharedPostCard } from "@/lib/postShare";
import { getSharedPost, listPostReposts, recordPostShare, setPostRepost } from "@/lib/postShare.functions";
import { notifyDirectMessageFn } from "@/lib/commNotify.functions";
import { useRealtimeTable } from '@/hooks/useRealtimeTable';
import { readFeedGif } from '@/lib/feedGif';
import { GifMessage } from '@/components/messaging/GifPicker';
import { gifMessage } from '@/lib/gifs';
import { FeedAuthorAvatar } from '@/components/FeedAuthorAvatar';

type Recipient = { id: string; username: string; avatar_url: string | null };
type SendStatus = "sending" | "sent" | "failed";
const shareKey = (viewer: string | undefined, source: ShareSource, postId: string) => ["post-share", viewer, source, postId];

/** A small picture loaded through the same per-request permission check as the profile itself. */
function MediaThumb({ id, viewer }: { id: string; viewer: string | undefined }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let blob: string | null = null, cancelled = false;
    const controller = new AbortController();
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        const res = await fetch(`/api/personal-media/${id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: "no-store", signal: controller.signal });
        if (!res.ok) return;
        const bytes = await res.blob();
        if (cancelled) return;
        blob = URL.createObjectURL(bytes); setUrl(blob);
      } catch { /* the tile stays a plain picture icon */ }
    })();
    return () => { cancelled = true; controller.abort(); if (blob) URL.revokeObjectURL(blob); };
  }, [id, viewer]);
  return url ? <StorageImage src={url} alt="" className="h-16 w-16 shrink-0 rounded-lg object-cover" /> : <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground" aria-label="Photo"><ImageIcon className="h-5 w-5" /></span>;
}

/** The post as the current reader may see it. Nothing is shown for a post they cannot open. */
export function SharedPostCardView({ card, source, postId, compact = false, large = false }: { card: SharedPostCard | undefined; source: ShareSource; postId: string; compact?: boolean; /** The full original post, as a repost shows it: author, whole caption and large media. */ large?: boolean }) {
  const { user } = useAuth();
  if (!card) return <div role="status" className="rounded-xl bg-card/80 p-3 text-xs text-muted-foreground ring-1 ring-border">Loading post…</div>;
  if (!card.available) return <div data-testid="shared-post-unavailable" className="rounded-xl border border-dashed border-border bg-card/60 p-3 text-xs text-muted-foreground">This post is no longer available.</div>;
  const first = card.media[0];
  const gif = source === 'feed' ? readFeedGif(card.caption) : { text: card.caption, gifId: null };
  if (large) return (
    <div data-testid="shared-post-card" className="min-w-0 rounded-xl bg-card p-3 text-left text-foreground ring-1 ring-border">
      <div className="flex min-w-0 items-center gap-2">
        <FeedAuthorAvatar userId={card.authorId} username={card.authorUsername} sizeClass="h-9 w-9" />
        <div className="min-w-0"><Link to="/@{$username}" params={{ username: card.authorUsername }} className="block truncate text-sm font-bold hover:underline">@{card.authorUsername}</Link><span className="block text-[11px] text-muted-foreground"><PostTime iso={card.createdAt} /> · Original post</span></div>
      </div>
      <Link to="/post/$kind/$id" params={{ kind: shareKind(source), id: postId }} data-testid="shared-post-open" className="mt-2 block rounded-lg hover:opacity-95 focus-visible:outline-2 focus-visible:outline-primary">
        {gif.text ? <span className="line-clamp-6 block whitespace-pre-wrap text-sm leading-6 [overflow-wrap:anywhere]">{gif.text}</span> : null}
        {gif.gifId ? <span className="mt-2 block"><GifMessage content={gifMessage(gif.gifId)} /></span>
          : card.imageUrl && isFeedVideoUrl(card.imageUrl) ? <span className="mt-2 flex h-40 items-center justify-center rounded-lg bg-muted text-muted-foreground" aria-label="Video"><Play className="h-8 w-8" /></span>
          : card.imageUrl ? <StorageImage src={card.imageUrl} alt="" loading="lazy" decoding="async" className="mt-2 max-h-96 w-full rounded-lg bg-muted object-contain" />
          : first?.kind === "image" ? <span className="mt-2 block"><MediaThumb id={first.id} viewer={user?.id} /></span>
          : first?.kind === "video" ? <span className="mt-2 flex h-40 items-center justify-center rounded-lg bg-muted text-muted-foreground" aria-label="Video"><Play className="h-8 w-8" /></span> : null}
        <span className="mt-2 block text-xs font-bold text-primary">Open original post</span>
      </Link>
    </div>
  );
  return (
    <Link to="/post/$kind/$id" params={{ kind: shareKind(source), id: postId }} data-testid="shared-post-card" className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl bg-card p-3 text-left text-foreground ring-1 ring-border hover:ring-primary/60">
      <span className="min-w-0">
        <span className="block truncate text-xs font-bold text-primary">Originally posted by @{card.authorUsername}</span>
        <span className={`mt-0.5 block text-sm [overflow-wrap:anywhere] ${compact ? "line-clamp-2" : "line-clamp-4"}`}>{shareExcerpt(gif.text, compact ? 120 : 280) || (card.imageUrl || first || gif.gifId ? "Shared a post" : "")}</span>
        <span className="mt-1 block text-[11px] text-muted-foreground"><PostTime iso={card.createdAt} /> · Open post</span>
      </span>
      {gif.gifId ? <GifMessage content={gifMessage(gif.gifId)} /> : card.imageUrl && isFeedVideoUrl(card.imageUrl) ? <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground" aria-label="Video"><Play className="h-5 w-5" /></span>
        : card.imageUrl ? <StorageImage src={card.imageUrl} alt="" loading="lazy" decoding="async" className="h-16 w-16 shrink-0 rounded-lg object-cover" />
        : first?.kind === "image" ? <MediaThumb id={first.id} viewer={user?.id} />
        : first?.kind === "video" ? <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground" aria-label="Video"><Play className="h-5 w-5" /></span> : null}
    </Link>
  );
}

/** A private message that carries a PullBid post link shows the post as a card, built for whoever is reading. */
export function MessagePostCard({ content }: { content: string }) {
  const { user } = useAuth();
  const target = useMemo(() => parseSharedPostLink(content, typeof window === "undefined" ? null : window.location.host), [content]);
  const load = useServerFn(getSharedPost);
  const query = useQuery({ queryKey: shareKey(user?.id, target?.source ?? "feed", target?.postId ?? ""), queryFn: () => { if (!target) throw new Error("No post selected"); return load({ data: target }); }, enabled: !!user && !!target, staleTime: 0, refetchInterval: 15_000, refetchOnWindowFocus: 'always', retry: false });
  const table = target?.source === 'personal' ? 'personal_social_posts' : 'posts';
  useRealtimeTable({ name: `shared-post-${target?.postId ?? 'none'}`, table, filter: target ? `id=eq.${target.postId}` : undefined, enabled: !!user && !!target, debounceMs: 150 }, () => { void query.refetch(); });
  if (!target) return null;
  if (query.isError) return <div className="rounded-xl border border-dashed border-border p-3 text-xs text-muted-foreground">This post could not be loaded. <button type="button" className="font-bold text-primary" onClick={(e) => { e.stopPropagation(); void query.refetch(); }}>Retry</button></div>;
  return <SharedPostCardView card={query.isFetching ? undefined : query.data?.card} source={target.source} postId={target.postId} compact />;
}

type ShareData = { card: SharedPostCard; state: import("@/lib/postShare").ShareState };
/** Repost is its own action: one tap shows the post on your profile and to your followers, credited to its author. */
export function useRepost(source: ShareSource, postId: string, enabled = true) {
  const { user } = useAuth();
  const client = useQueryClient();
  const load = useServerFn(getSharedPost), save = useServerFn(setPostRepost);
  const key = shareKey(user?.id, source, postId);
  const query = useQuery({ queryKey: key, queryFn: () => load({ data: { source, postId } }), enabled: !!user && enabled, staleTime: 15_000, retry: false });
  const [busy, setBusy] = useState(false);
  const card = query.data?.card, state = query.data?.state;
  const available = !!user && !!state?.repostEnabled && !!card?.available && !card.mine;
  async function toggle() {
    if (!available || !state || busy) return;
    const on = !state.reposted;
    setBusy(true);
    client.setQueryData(key, (old: ShareData | undefined) => old ? { ...old, state: applyRepostChoice(old.state, on) } : old);
    try {
      const next = await save({ data: { source, postId, on } });
      client.setQueryData(key, (old: ShareData | undefined) => old ? { ...old, state: next } : old);
      void client.invalidateQueries({ queryKey: ["post-reposts"] });
      void client.refetchQueries({ queryKey: ["post-reposts"] });
      toast.success(on ? "Reposted to your profile and the Community feed" : "Repost removed");
    } catch (e) {
      client.setQueryData(key, (old: ShareData | undefined) => old ? { ...old, state } : old);
      toast.error(e instanceof Error ? e.message : "The repost could not be saved.");
    } finally { setBusy(false); }
  }
  return { available, reposted: !!state?.reposted, count: state?.repostCount ?? null, busy, toggle };
}

export function PostRepostButton({ source, postId, className = "", rail = false, enabled = true }: { source: ShareSource; postId: string; className?: string; rail?: boolean; enabled?: boolean }) {
  // The repost state is read only once the post is close to the screen, so a long feed does not ask for every post at once.
  const holder = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = holder.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === "undefined") { setSeen(true); return; }
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setSeen(true); }, { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  const r = useRepost(source, postId, enabled && seen);
  const label = r.reposted ? "Undo repost" : "Repost";
  return (
    <span ref={holder} className="inline-flex min-h-px min-w-px items-center">
      {!r.available ? null
        : rail ? <button type="button" data-testid="repost-button" aria-label={label} aria-pressed={r.reposted} title={label} disabled={r.busy} onClick={(e) => { e.stopPropagation(); void r.toggle(); }} className={`${className} ${r.reposted ? "text-primary" : ""}`}><Repeat2 className="h-5 w-5" />{r.count ? <span className="tabular-nums">{r.count}</span> : null}</button>
        : <Button type="button" size="sm" variant="ghost" data-testid="repost-button" aria-label={label} aria-pressed={r.reposted} title={label} disabled={r.busy} className={`h-8 min-w-11 gap-1 px-2 ${r.reposted ? "text-primary" : ""} ${className}`} onClick={(e) => { e.stopPropagation(); void r.toggle(); }}><Repeat2 className="size-4" />{r.reposted ? "Reposted" : "Repost"}{r.count ? <span className="text-xs tabular-nums">{r.count}</span> : null}</Button>}
    </span>
  );
}

export function PostShareButton({ source, postId, className = "" }: { source: ShareSource; postId: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" variant="ghost" aria-label="Share post" aria-haspopup="dialog" className={`h-8 min-w-11 gap-1 px-2 ${className}`} onClick={(e) => { e.stopPropagation(); setOpen(true); }}><Share2 className="size-4" />Share</Button>
      {open && <PostShareSheet source={source} postId={postId} onClose={() => setOpen(false)} />}
    </>
  );
}

export function PostShareSheet({ source, postId, onClose }: { source: ShareSource; postId: string; onClose: () => void }) {
  useTxLanguage();
  const { user, profile } = useAuth();
  const returnTo = useReturnTo();
  const client = useQueryClient();
  const load = useServerFn(getSharedPost), count = useServerFn(recordPostShare), notifyDm = useServerFn(notifyDirectMessageFn);
  const key = shareKey(user?.id, source, postId);
  const query = useQuery({ queryKey: key, queryFn: () => load({ data: { source, postId } }), enabled: !!user, staleTime: 15_000, retry: false });
  const [view, setView] = useState<"menu" | "message" | "group">("menu");
  const url = postShareUrl(source, postId, typeof window === "undefined" ? undefined : window.location.origin);
  const card = query.data?.card;
  const shareText = card?.available ? `Post by @${card.authorUsername} on PullBid Live` : "A post on PullBid Live";
  const smsHref = `sms:?&body=${encodeURIComponent(`${shareText} ${url}`)}`;
  const mailHref = `mailto:?subject=${encodeURIComponent(shareText)}&body=${encodeURIComponent(`${shareText}\n${url}`)}`;
  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", key);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", key); };
  }, [onClose]);

  const counted = (channel: "link" | "external") => { if (user && card?.available) void count({ data: { source, postId, channel, recipientId: null } }).catch(() => {}); };
  async function copy() {
    try { await navigator.clipboard.writeText(url); toast.success("Link copied"); counted("link"); }
    catch { toast.error("Couldn't copy. Press and hold the link to copy it."); }
  }
  async function external() {
    if (!canNativeShare) return copy();
    try { await navigator.share({ title: card?.available ? `Post by @${card.authorUsername} on PullBid Live` : "A post on PullBid Live", url }); counted("external"); }
    catch (e) { if ((e as Error)?.name !== "AbortError") void copy(); }
  }
  const row = "grid min-h-12 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold hover:bg-muted disabled:opacity-50";
  return (
    <div role="dialog" aria-modal="true" aria-label="Share post" data-testid="post-share-sheet" onClick={onClose} className="fixed inset-0 z-[210] flex items-end justify-center bg-background/70 backdrop-blur-sm sm:items-center">
      <div onClick={(e) => e.stopPropagation()} className="flex max-h-[85dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-card pb-[env(safe-area-inset-bottom)] shadow-2xl ring-1 ring-border sm:max-w-sm sm:rounded-2xl">
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-3 pt-3">
          {view !== "menu" ? <button type="button" aria-label="Back to share options" onClick={() => setView("menu")} className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-muted"><ArrowLeft className="h-4 w-4" /></button> : <span className="w-2" />}
          <h2 className="truncate text-base font-bold">{view === "message" ? "Send in Message" : view === "group" ? tx("Send to Group") : "Share post"}</h2>
          <button type="button" aria-label="Close share" onClick={onClose} className="flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"><X className="h-4 w-4" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          {user && <div className="mb-2"><SharedPostCardView card={query.isError ? { available: false } : card} source={source} postId={postId} compact /></div>}
          {view === "menu" ? (
            <div className="space-y-1">
              {user && card?.available && (
                <button type="button" className={row} onClick={() => setView("message")}>
                  <MessageCircle className="h-5 w-5 text-primary" /><span className="min-w-0"><span className="block">Send in Message</span><span className="block truncate text-xs font-normal text-muted-foreground">Send it to members as a post card.</span></span><span />
                </button>
              )}
              {user && card?.available && <Button variant="ghost" className={`${row} h-auto justify-start`} onClick={() => setView("group")}><Users className="h-5 w-5 text-gold" /><span>{tx("Send to Group")}</span></Button>}
              {(!user || card?.available) && <>
                <button type="button" className={row} onClick={() => void copy()}><Copy className="h-5 w-5 text-primary" /><span className="min-w-0"><span className="block">Copy Link</span><span className="block truncate text-xs font-normal text-muted-foreground">{url}</span></span><span /></button>
                <a className={row} href={smsHref} data-testid="share-sms" onClick={() => counted("external")}><MessageSquareText className="h-5 w-5 text-primary" /><span className="min-w-0"><span className="block">Text Message</span><span className="block truncate text-xs font-normal text-muted-foreground">Send the link by text (SMS).</span></span><span /></a>
                <a className={row} href={mailHref} data-testid="share-email" onClick={() => counted("external")}><Mail className="h-5 w-5 text-primary" /><span className="min-w-0"><span className="block">Email</span><span className="block truncate text-xs font-normal text-muted-foreground">Send the link by email.</span></span><span /></a>
                {canNativeShare && <button type="button" className={row} onClick={() => void external()}><Share2 className="h-5 w-5 text-primary" /><span className="min-w-0"><span className="block">More Options</span><span className="block truncate text-xs font-normal text-muted-foreground">Open this device's share menu.</span></span><span /></button>}
              </>}
              {!user && <Button asChild variant="outline" className="mt-2 w-full"><Link to="/auth" search={{ returnTo }}>Sign in to repost or send in a message</Link></Button>}
            </div>
          ) : view === "group" && user && card?.available ? <SendToGroup url={postShareUrl(source, postId)} /> : user && profile?.username && card?.available ? (
            <SendInMessage senderId={user.id} senderName={profile.username} url={postShareUrl(source, postId)} onSent={async (recipientId, messageId) => { void notifyDm({ data: { messageId } }).catch(() => {}); void count({ data: { source, postId, channel: "message", recipientId } }).catch(() => {}); }} />
          ) : <p className="py-6 text-center text-sm text-muted-foreground">This post can't be sent right now.</p>}
        </div>
      </div>
    </div>
  );
}

function SendInMessage({ senderId, senderName, url, onSent }: { senderId: string; senderName: string; url: string; onSent: (recipientId: string, messageId: string) => void | Promise<void> }) {
  const [people, setPeople] = useState<Recipient[] | null>(null);
  const [found, setFound] = useState<Recipient[]>([]);
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Recipient[]>([]);
  const [status, setStatus] = useState<Record<string, { state: SendStatus; error?: string }>>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [f, dms] = await Promise.all([
        supabase.from("follows").select("followee_id").eq("follower_id", senderId).limit(40),
        supabase.from("direct_messages").select("sender_id, recipient_id, created_at").or(`sender_id.eq.${senderId},recipient_id.eq.${senderId}`).order("created_at", { ascending: false }).limit(30),
      ]);
      const ids = [...new Set([...(dms.data ?? []).map((m) => (m.sender_id === senderId ? m.recipient_id : m.sender_id)), ...(f.data ?? []).map((r) => r.followee_id)])].filter((id) => id && id !== senderId);
      if (!ids.length) { if (!cancelled) setPeople([]); return; }
      const { data } = await (supabase.rpc as unknown as (fn: string, args: object) => Promise<{ data: Recipient[] | null }>)("public_profiles_by_ids", { _ids: ids });
      const byId = new Map((data ?? []).map((p) => [p.id, p]));
      if (!cancelled) setPeople(ids.flatMap((id) => { const p = byId.get(id); return p?.username ? [p] : []; }).slice(0, 30));
    })().catch(() => { if (!cancelled) setPeople([]); });
    return () => { cancelled = true; };
  }, [senderId]);

  useEffect(() => {
    const q = text.trim();
    if (q.length < 2) { setFound([]); return; }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const { data } = await (supabase.rpc as unknown as (fn: string, args: object) => Promise<{ data: Recipient[] | null }>)("search_public_profiles", { _query: q, _limit: 10 });
      if (!cancelled) setFound((data ?? []).filter((p) => p.id !== senderId && p.username));
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [text, senderId]);

  const toggle = (r: Recipient) => setPicked((list) => list.some((p) => p.id === r.id) ? list.filter((p) => p.id !== r.id) : list.length >= 10 ? list : [...list, r]);
  async function sendTo(r: Recipient) {
    setStatus((s) => ({ ...s, [r.id]: { state: "sending" } }));
    const id = crypto.randomUUID();
    const { error } = await supabase.from("direct_messages").insert({ id, sender_id: senderId, sender_username: senderName, recipient_id: r.id, content: sharedPostMessage(url), kind: "text" });
    if (error) { setStatus((s) => ({ ...s, [r.id]: { state: "failed", error: error.message } })); return; }
    setStatus((s) => ({ ...s, [r.id]: { state: "sent" } }));
    void onSent(r.id, id);
  }
  async function sendAll() {
    const todo = picked.filter((r) => status[r.id]?.state !== "sent" && status[r.id]?.state !== "sending");
    await Promise.all(todo.map(sendTo));
  }
  const list = text.trim().length >= 2 ? found : people ?? [];
  const pending = picked.filter((r) => status[r.id]?.state !== "sent");
  const sending = picked.some((r) => status[r.id]?.state === "sending");
  const allSent = picked.length > 0 && pending.length === 0;

  return (
    <div className="space-y-3">
      <label className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 rounded-full bg-input px-3">
        <Search className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search members" aria-label="Search members" className="min-h-11 min-w-0 bg-transparent text-base outline-hidden sm:text-sm" />
      </label>
      {picked.length > 0 && (
        <ul aria-label="Chosen recipients" className="space-y-1">
          {picked.map((r) => {
            const st = status[r.id];
            return (
              <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg bg-muted/60 px-3 py-1.5 text-sm">
                <span className="min-w-0"><span className="block truncate font-semibold">@{r.username}</span>{st?.state === "failed" && <span role="alert" className="block text-xs text-destructive [overflow-wrap:anywhere]">Not sent: {st.error}</span>}</span>
                {st?.state === "sent" ? <span className="flex items-center gap-1 text-xs font-bold text-primary"><Check className="h-4 w-4" />Sent</span>
                  : st?.state === "sending" ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Sending" />
                  : st?.state === "failed" ? <Button type="button" size="sm" variant="outline" onClick={() => void sendTo(r)}>Retry</Button>
                  : <button type="button" aria-label={`Remove @${r.username}`} onClick={() => toggle(r)} className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-muted"><X className="h-4 w-4" /></button>}
              </li>
            );
          })}
        </ul>
      )}
      <div role="list" aria-label={text.trim().length >= 2 ? "Search results" : "Recent and followed members"} className="max-h-56 space-y-1 overflow-y-auto">
        {people === null && text.trim().length < 2 && <p role="status" className="py-3 text-center text-xs text-muted-foreground">Loading members…</p>}
        {list.filter((r) => !picked.some((p) => p.id === r.id)).map((r) => (
          <button role="listitem" key={r.id} type="button" onClick={() => toggle(r)} className="grid min-h-11 w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-lg px-2 text-left text-sm hover:bg-muted">
            <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-muted text-xs font-bold">{r.avatar_url ? <StorageImage src={r.avatar_url} alt="" className="h-full w-full object-cover" /> : r.username.slice(0, 1).toUpperCase()}</span>
            <span className="truncate font-semibold">@{r.username}</span>
          </button>
        ))}
        {people !== null && list.length === 0 && <p className="py-3 text-center text-xs text-muted-foreground">{text.trim().length >= 2 ? "No members found." : "Search for a member to send this post to."}</p>}
      </div>
      {allSent ? <p role="status" className="rounded-lg bg-primary/10 py-2 text-center text-sm font-bold text-primary">Sent to {picked.length} {picked.length === 1 ? "member" : "members"}</p>
        : <Button type="button" className="w-full" disabled={!pending.length || sending} onClick={() => void sendAll()}><Send className="size-4" />{sending ? "Sending…" : pending.length ? `Send to ${pending.length} ${pending.length === 1 ? "member" : "members"}` : "Choose who to send to"}</Button>}
    </div>
  );
}

/** Reposts by the people the viewer follows (feed) or by one member (their profile). Empty until reposting is turned on. */
export function useReposts(viewer: string | undefined, userId?: string) {
  const load = useServerFn(listPostReposts);
  return useQuery({ queryKey: ["post-reposts", viewer, userId ?? "feed"], queryFn: () => load({ data: userId ? { userId } : {} }), enabled: !!viewer, staleTime: 0, refetchInterval: 20_000, refetchOnWindowFocus: "always", retry: 1 });
}

/** A repost always names both people and links to the original; it never looks like the reposter's own post. */
export function RepostItemView({ entry }: { entry: RepostEntry }) {
  const client = useQueryClient();
  const undo = useServerFn(setPostRepost);
  const [busy, setBusy] = useState(false);
  return (
    <div data-testid="repost-item" className="pb-panel relative p-4">
      <div className="mb-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground"><FeedAuthorAvatar userId={entry.reposterId} username={entry.reposterUsername} sizeClass="h-8 w-8" /><Repeat2 className="h-3.5 w-3.5 shrink-0 text-primary" /><span className="min-w-0 break-words">Reposted by <Link to="/@{$username}" params={{ username: entry.reposterUsername }} className="font-bold text-foreground hover:underline">@{entry.reposterUsername}</Link> · <PostTime iso={entry.createdAt} /></span></div>
        {entry.mine && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={async () => { setBusy(true); try { await undo({ data: { source: entry.source, postId: entry.postId, on: false } }); await client.invalidateQueries({ queryKey: ["post-reposts"] }); await client.invalidateQueries({ queryKey: ["post-share"] }); toast.success("Repost removed"); } catch (e) { toast.error(e instanceof Error ? e.message : "The repost could not be removed."); } finally { setBusy(false); } }}><RotateCcw className="size-3.5" />Undo repost</Button>}
      </div>
      <SharedPostCardView card={entry.card} source={entry.source} postId={entry.postId} large />
    </div>
  );
}

export function ProfileReposts({ userId }: { userId: string }) {
  const { user } = useAuth();
  const query = useReposts(user?.id, userId);
  if (!query.data?.enabled || !query.data.items.length) return null;
  return <section aria-label="Reposts" data-testid="profile-reposts" className="mb-6 space-y-3"><h3 className="text-sm font-bold">Reposts</h3>{query.data.items.map((entry) => <RepostItemView key={entry.id} entry={entry} />)}</section>;
}
