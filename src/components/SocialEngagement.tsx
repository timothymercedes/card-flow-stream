import { useEffect, useRef, useState } from 'react';
import { ActivityDot } from "@/components/ActivityDot";
import { Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Heart, MessageCircle, Plus, Reply, Send, Pencil, Trash2, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { useReturnTo } from '@/hooks/useReturnTo';
import { useElementNear, useElementOnScreen } from '@/hooks/useNearViewport';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { SOCIAL_REACTIONS, threadComments, type SocialSource, type ReactionSummary, type ReactionKey, type SocialComment } from '@/lib/socialInteractions';
import { getSocialThread, getSocialReactors, setSocialReaction, addSocialComment, changeSocialComment } from '@/lib/socialInteractions.functions';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { UserAvatar } from '@/components/UserAvatar';
import { PostRepostButton, PostShareButton } from '@/components/PostShare';
import { SaveItemButton } from '@/components/SaveItemButton';
import { EmojiPicker, insertAtCursor } from '@/components/EmojiPicker';
import { GifMessage, GifPicker } from '@/components/messaging/GifPicker';
import { gifIdFromMessage, gifMessage } from '@/lib/gifs';

function useEngagement(source: SocialSource, postId: string) {
  const { user } = useAuth();
  const [limit, setLimit] = useState(100);
  const get = useServerFn(getSocialThread);
  const client = useQueryClient();
  const prefix = ['social-engagement', user?.id, source, postId];
  // A long page of posts used to ask for every post's reactions and comments at once and again every 15 seconds.
  // Each post now asks when it comes near the screen and keeps itself current only while it is on screen.
  // The element is kept in state: the loading line and the loaded block are different elements, and a member whose
  // sign-in arrives after the first draw gets an element only then.
  const [element, anchor] = useState<HTMLDivElement | null>(null);
  const near = useElementNear(element), onScreen = useElementOnScreen(element);
  const query = useQuery({ queryKey: [...prefix, limit], queryFn: () => get({ data: { source, postId, limit } }), enabled: !!user && near, retry: false, staleTime: 10_000, refetchInterval: onScreen ? 15_000 : false });
  const refresh = () => client.invalidateQueries({ queryKey: prefix });
  return { user, query, refresh, limit, setLimit, anchor };
}

function ReactionControl({ rows, kind, targetId, busy, choose }: { rows: ReactionSummary[]; kind: 'post' | 'comment' | 'photo'; targetId: string; busy: boolean; choose: (reaction: ReactionKey | null) => void }) {
  const [open, setOpen] = useState(false);
  const items = rows.filter(r => r.kind === kind && r.target_id === targetId);
  const mine = items.find(r => r.mine)?.reaction;
  const select = (key: ReactionKey) => { choose(mine === key ? null : key); setOpen(false); };
  if (kind === 'photo') return <Button type="button" variant="ghost" size="sm" aria-label="Heart photo" aria-pressed={mine === 'love'} disabled={busy} onClick={() => select('love')} className={mine ? 'text-primary' : 'text-muted-foreground'}><Heart className={mine ? 'size-4 fill-current' : 'size-4'} /><span>{items.reduce((n, r) => n + r.count, 0)}</span></Button>;
  return <div className="flex min-w-0 flex-wrap items-center gap-1">
    {items.map(r => <Button key={r.reaction} type="button" size="sm" variant={r.mine ? 'secondary' : 'ghost'} className="h-8 gap-1 px-2" aria-label={`${SOCIAL_REACTIONS.find(x => x.key === r.reaction)?.label ?? r.reaction}: ${r.count}`} aria-pressed={r.mine} disabled={busy} onClick={() => select(r.reaction as ReactionKey)}><span>{SOCIAL_REACTIONS.find(x => x.key === r.reaction)?.emoji ?? '👍'}</span><span className="text-xs tabular-nums">{r.count}</span></Button>)}
    <Popover open={open} onOpenChange={setOpen}><PopoverTrigger asChild><Button type="button" variant="ghost" size="sm" className="h-8 gap-1 px-2" aria-label={kind === 'comment' ? 'React to comment' : 'React to post'} disabled={busy}><Plus className="size-3.5" />React</Button></PopoverTrigger><PopoverContent className="personal-profile-theme z-[300] grid w-64 grid-cols-3 gap-1 p-2" align="start">{SOCIAL_REACTIONS.map(r => <Button key={r.key} type="button" variant={mine === r.key ? 'secondary' : 'ghost'} className="h-14 flex-col gap-1" aria-label={r.label} aria-pressed={mine === r.key} onClick={() => select(r.key)}><span className="text-xl">{r.emoji}</span><span className="text-[10px]">{r.label}</span></Button>)}</PopoverContent></Popover>
  </div>;
}

/** Only the person who posted gets this: the members behind the reaction counts on their post, picture or video. */
function WhoReacted({ source, postId, count }: { source: SocialSource; postId: string; count: number }) {
  const [open, setOpen] = useState(false);
  const { user } = useAuth();
  const get = useServerFn(getSocialReactors);
  const list = useQuery({ queryKey: ['social-reactors', user?.id, source, postId, count], queryFn: () => get({ data: { source, postId } }), enabled: open && !!user, retry: false });
  return <>
    <Button type="button" size="sm" variant="ghost" className="h-8 gap-1 px-2" data-testid="who-reacted" onClick={() => setOpen(true)}><Users className="size-3.5" />Who reacted</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[80dvh] w-[min(94vw,420px)] overflow-y-auto">
        <DialogTitle>Who reacted</DialogTitle>
        <DialogDescription>Only you can see this list.</DialogDescription>
        {list.isPending && <p role="status" className="text-sm text-muted-foreground">Loading…</p>}
        {list.isError && <p role="alert" className="text-sm">The list could not load. <Button size="sm" variant="ghost" onClick={() => void list.refetch()}>Retry</Button></p>}
        {list.data && !list.data.length && <p className="text-sm text-muted-foreground">No reactions to show.</p>}
        <ul className="space-y-1">
          {(list.data ?? []).map(r => <li key={`${r.user_id}:${r.kind}`} className="grid min-h-11 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
            <UserAvatar username={r.username} avatarUrl={r.avatar_url} noLink size="sm" />
            <Link to="/@{$username}" params={{ username: r.username }} className="min-w-0 truncate text-sm font-semibold text-primary" onClick={() => setOpen(false)}>@{r.username}</Link>
            <span className="text-sm" aria-label={SOCIAL_REACTIONS.find(x => x.key === r.reaction)?.label ?? r.reaction}>{SOCIAL_REACTIONS.find(x => x.key === r.reaction)?.emoji ?? '❤️'}{r.kind === 'photo' ? <span className="ml-1 text-[10px] text-muted-foreground">picture</span> : null}</span>
          </li>)}
        </ul>
      </DialogContent>
    </Dialog>
  </>;
}

export function PhotoHeart({ source, postId, photoId }: { source: SocialSource; postId: string; photoId: string }) {
  const { user, query, refresh, anchor } = useEngagement(source, postId);
  const set = useServerFn(setSocialReaction);
  const [busy, setBusy] = useState(false);
  const returnTo = useReturnTo();
  if (!user) return <Button asChild size="sm" variant="ghost"><Link to="/auth" search={{ returnTo }}><Heart className="size-4" />Sign in to heart</Link></Button>;
  if (!query.data) return <div ref={anchor} className="inline-flex"><Button variant="ghost" size="sm" disabled={query.isPending} onClick={() => void query.refetch()}><Heart className="size-4" />{query.isError ? 'Retry hearts' : '…'}</Button></div>;
  return <div ref={anchor} className="inline-flex"><ReactionControl rows={query.data.reactions} kind="photo" targetId={photoId} busy={busy} choose={async reaction => { setBusy(true); try { await set({ data: { source, postId, kind: 'photo', targetId: photoId, reaction } }); await refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : 'Heart could not be saved.'); } finally { setBusy(false); } }} /></div>;
}

export function SocialEngagement({ source, postId, allowComments = true, defaultOpen = false }: { source: SocialSource; postId: string; allowComments?: boolean; defaultOpen?: boolean }) {
  const { user, query, refresh, limit, setLimit, anchor } = useEngagement(source, postId);
  const react = useServerFn(setSocialReaction), add = useServerFn(addSocialComment), change = useServerFn(changeSocialComment);
  const [open, setOpen] = useState(defaultOpen);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<SocialComment | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const returnTo = useReturnTo();
  const viewer = useRef(user?.id); viewer.current = user?.id;
  const addEmoji = (emoji: string) => {
    const el = input.current;
    const next = insertAtCursor(text, emoji, el?.selectionStart ?? null, el?.selectionEnd ?? null, 2000);
    setText(next.text);
    requestAnimationFrame(() => { const box = input.current; if (!box) return; box.focus(); box.setSelectionRange(next.caret, next.caret); });
  };
  useEffect(() => { setOpen(defaultOpen); setText(''); setReplyTo(null); setEditing(null); setBusy(false); }, [user?.id, source, postId, defaultOpen]);
  useEffect(() => {
    const match = window.location.hash.match(/^#post-([^&]+)(?:&comment=(.+))?$/);
    if (match?.[1] === postId) {
      setOpen(true);
      const id = match[2] ? `comment-${match[2]}` : `post-${postId}`;
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'center' }));
    }
  }, [postId, query.data]);
  const run = async (fn: () => Promise<unknown>) => { const actor = user?.id; setBusy(true); try { await fn(); if (viewer.current === actor) await refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save.'); } finally { if (viewer.current === actor) setBusy(false); } };
  if (!user) return <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-2"><Button asChild variant="ghost" size="sm"><Link to="/auth" search={{ returnTo }}><Heart className="size-4" />Sign in to react or reply</Link></Button>{source !== 'community' && <PostShareButton source={source} postId={postId} />}</div>;
  if (query.isError) return <div ref={anchor} className="mt-3 text-xs" role="alert">Reactions and comments unavailable. <Button size="sm" variant="ghost" onClick={() => void query.refetch()}>Retry</Button></div>;
  if (!query.data) return <div ref={anchor} className="mt-3 text-xs text-muted-foreground" role="status">Loading reactions…</div>;
  const { comments, reactions } = query.data;
  const tree = threadComments(comments);
  const choose = (kind: 'post' | 'comment', targetId: string, reaction: ReactionKey | null) => void run(() => react({ data: { source, postId, kind, targetId, reaction } }));
  const renderComment = (c: SocialComment, depth = 0): React.ReactNode => <div id={`comment-${c.id}`} key={c.id} className={`${depth ? 'ml-3 border-l border-border pl-3' : ''} mt-3 min-w-0 scroll-mt-24`}>
    <div className="flex flex-wrap items-center gap-2"><Link to="/@{$username}" params={{ username: c.username }} className="text-xs font-semibold text-primary">@{c.username}</Link><ActivityDot inline userId={c.user_id} /><time className="text-[10px] text-muted-foreground">{new Date(c.created_at).toLocaleDateString()}</time></div>
    {gifIdFromMessage(c.content) ? <div className="mt-1"><GifMessage content={c.content} /></div> : <p className="mt-1 whitespace-pre-wrap break-words text-sm">{c.content}</p>}
    <div className="mt-1 flex flex-wrap items-center gap-1"><ReactionControl rows={reactions} kind="comment" targetId={c.id} busy={busy} choose={r => choose('comment', c.id, r)} /><Button type="button" size="sm" variant="ghost" disabled={!allowComments || busy} onClick={() => { setReplyTo(c); setEditing(null); setText(''); input.current?.focus(); }}><Reply className="size-3.5" />Reply</Button>{c.user_id === user.id && <>{!gifIdFromMessage(c.content) && <Button variant="ghost" size="icon" className="size-8" aria-label="Edit comment" title="Edit comment" disabled={busy} onClick={() => { setEditing(c.id); setReplyTo(null); setText(c.content); input.current?.focus(); }}><Pencil className="size-3.5" /></Button>}<Button variant="ghost" size="icon" className="size-8" aria-label="Delete comment" title="Delete comment" disabled={busy} onClick={() => { if (confirm('Delete your comment?')) void run(() => change({ data: { source, postId, id: c.id, action: 'delete_comment' } })); }}><Trash2 className="size-3.5" /></Button></>}</div>
    {(tree.replies.get(c.id) ?? []).map(r => renderComment(r, depth < 3 ? depth + 1 : 0))}
  </div>;
  return <div ref={anchor} className="mt-3 min-w-0 border-t border-border pt-2" data-social-post={postId}>
    <div className="flex flex-wrap items-center gap-2"><ReactionControl rows={reactions} kind="post" targetId={postId} busy={busy} choose={r => choose('post', postId, r)} />{query.data.owner && reactions.some(r => r.kind === 'post' || r.kind === 'photo') && <WhoReacted source={source} postId={postId} count={reactions.reduce((n, r) => n + (r.kind === 'comment' ? 0 : r.count), 0)} />}<Button type="button" size="sm" variant="ghost" onClick={() => setOpen(!open)} aria-label={`Comments: ${comments.length}`} aria-expanded={open}><MessageCircle className="size-4" />{comments.length}{query.data.hasMore ? '+' : ''}</Button>{source !== 'community' && <><PostRepostButton source={source} postId={postId} /><PostShareButton source={source} postId={postId} /></>}<SaveItemButton source="post" itemId={postId} /></div>
    {open && <div className="min-w-0">{tree.roots.map(c => renderComment(c))}{!comments.length && <p className="py-3 text-xs text-muted-foreground">No comments yet.</p>}{query.data.hasMore && <Button size="sm" variant="ghost" disabled={limit >= 2000} onClick={() => setLimit(Math.min(2000, limit + 100))}>More comments</Button>}
      {(allowComments || editing) ? <form className="mt-3 space-y-2" onSubmit={e => { e.preventDefault(); if (!text.trim()) return; const content = text; void run(async () => { if (editing) await change({ data: { source, postId, id: editing, action: 'edit_comment', content } }); else await add({ data: { source, postId, content, parentId: replyTo?.id ?? null } }); if (viewer.current === user.id) { setText(''); setReplyTo(null); setEditing(null); } }); }}>
        {(replyTo || editing) && <div className="flex items-center justify-between text-xs text-muted-foreground"><span>{editing ? 'Editing your comment' : `Replying to @${replyTo?.username}`}</span><Button variant="ghost" type="button" size="icon" className="size-7" aria-label="Cancel reply or edit" onClick={() => { setReplyTo(null); setEditing(null); setText(''); }}><X className="size-3.5" /></Button></div>}
        <div className="flex items-end gap-2"><Textarea ref={input} aria-label={replyTo ? 'Write a reply' : 'Write a comment'} placeholder={replyTo ? `Reply to @${replyTo.username}…` : 'Write a comment…'} value={text} onChange={e => setText(e.target.value)} maxLength={2000} rows={2} className="min-w-0 flex-1" />{!editing && <GifPicker disabled={busy} onSend={id => void run(async () => { await add({ data: { source, postId, content: gifMessage(id), parentId: replyTo?.id ?? null } }); if (viewer.current === user.id) setReplyTo(null); })} />}<EmojiPicker onPick={addEmoji} disabled={busy} /><Button type="submit" size="icon" aria-label={editing ? 'Save comment' : replyTo ? 'Send reply' : 'Send comment'} title={replyTo ? 'Send reply' : 'Send comment'} disabled={busy || !text.trim()}><Send className="size-4" /></Button></div>
      </form> : <p className="mt-3 text-xs text-muted-foreground">Comments are turned off.</p>}
    </div>}
  </div>;
}