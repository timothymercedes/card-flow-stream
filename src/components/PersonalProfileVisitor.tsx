import { SocialEngagement, PhotoHeart } from "./SocialEngagement";
import { ProfileBadges } from "@/components/ProfileBadges";
import { ProfileFollowCounts } from '@/components/ProfileFollowCounts';
import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Gem, Lock, ShieldCheck, MessageCircle, Sparkles, Pin, Share2, UserPlus, UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { PERSONAL_PROFILE_TABS, type PersonalProfileTab } from '@/lib/personalProfilePreview';
import { loadPersonalVisitor, interactPersonalVisitor, staffOpenPrivateProfile } from '@/lib/personalProfileVisitor.functions';
import { CommunityProfilePosts } from '@/components/CommunityProfilePosts';
import { AvatarLightbox } from '@/components/AvatarLightbox';
import { PersonalPhotoViewer } from './PersonalPhotoViewer';
import { profilePhotos } from '@/lib/personalPhotoPrivacy';
import { StoryRail } from './StoryRail';
import { StoryHighlights } from './StoryHighlights';

/** Media fetched through the server authorization route only. */
function VisitorMedia({ id, kind, viewer }: { id: string; kind: string; viewer: string | undefined }) {
  const [url, setUrl] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let blob: string | null = null; let cancelled = false; let generation = 0;
    const clear = () => { if (blob) URL.revokeObjectURL(blob); blob = null; if (!cancelled) setUrl(null); };
    clear(); setUnavailable(false);
    const reload = async () => {
      const current = ++generation;
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        const res = await fetch(`/api/personal-media/${id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: 'no-store' });
        if (cancelled || current !== generation) return;
        if (!res.ok) { clear(); setUnavailable(true); return; }
        const bytes = await res.blob();
        if (cancelled || current !== generation) return;
        clear(); blob = URL.createObjectURL(bytes); setUrl(blob); setUnavailable(false);
      } catch { if (!cancelled && current === generation) { clear(); setUnavailable(true); } }
    };
    const recheck = () => { if (document.hidden) { ++generation; clear(); } else void reload(); };
    void reload();
    const timer = window.setInterval(recheck, 60_000);
    window.addEventListener('focus', recheck); document.addEventListener('visibilitychange', recheck);
    return () => { cancelled = true; ++generation; clear(); window.clearInterval(timer); window.removeEventListener('focus', recheck); document.removeEventListener('visibilitychange', recheck); };
  }, [id, viewer]);
  if (!url) return <div className="personal-empty" role="status">{unavailable ? 'Media unavailable' : 'Loading media…'}</div>;
  return kind === 'video' ? <video src={url} controls playsInline preload="metadata" className="w-full" aria-label="Post video" /> : <PersonalPhotoViewer key={url} src={url} alt="Profile photograph" />;
}

const LABELS: Record<string, string> = { public: 'Public', followers: 'Followers', friends: 'Close friends', only_me: 'Only me' };
export function PersonalProfileVisitor({ username }: { username: string }) {
  const { session } = useAuth();
  const viewer = session?.user.id;
  const load = useServerFn(loadPersonalVisitor), interact = useServerFn(interactPersonalVisitor), staffOpen = useServerFn(staffOpenPrivateProfile);
  type StaffView = Awaited<ReturnType<typeof staffOpenPrivateProfile>>;
  const [staffView, setStaffView] = useState<StaffView | null>(null);
  const [staffReason, setStaffReason] = useState('');
  const [staffBusy, setStaffBusy] = useState(false);
  const client = useQueryClient();
  const key = ['personal-visitor', viewer ?? 'guest', username];
  const q = useInfiniteQuery({ queryKey: key, initialPageParam: 0, queryFn: ({ pageParam }) => load({ data: { username, cursor: pageParam } }), getNextPageParam: last => last.nextCursor ?? undefined, staleTime: 30_000, retry: false });
  const [tab, setTab] = useState<PersonalProfileTab>('Posts');
  const [open, setOpen] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [following, setFollowing] = useState(false);
  const [followDelta, setFollowDelta] = useState(0);
  useEffect(() => { setOpen(null); setComment(''); setError(''); setTab('Posts'); setStaffView(null); setStaffReason(''); }, [viewer, username]);
  const ownerId = q.data?.pages[0]?.extras?.profile_id;
  useEffect(() => {
    setFollowDelta(0);
    if (!viewer || !ownerId || viewer === ownerId) { setFollowing(false); return; }
    void supabase.from('follows').select('follower_id').eq('follower_id', viewer).eq('followee_id', ownerId).maybeSingle().then(({ data }) => setFollowing(!!data));
  }, [viewer, ownerId]);
  if (q.isPending) return <div className="personal-empty" role="status" aria-live="polite">Opening personal profile…</div>;
  if (q.isError) return <div className="personal-empty" role="alert"><Lock /><h1>Profile couldn’t load</h1><p>Something went wrong. Please try again.</p><Button onClick={() => q.refetch()}>Try again</Button></div>;
  const first = staffView ?? q.data.pages[0];
  if (!first || first.unavailable) return <div className="personal-empty" data-profile-state="unavailable"><Lock /><h1>This profile isn’t available to you.</h1><p>It may be private, or it may not exist.</p><Button asChild variant="outline"><Link to="/">Back to PullBid Live</Link></Button></div>;
  const pages = staffView ? [staffView] : q.data.pages.filter(p => !p.unavailable);
  const posts = pages.flatMap(p => p.posts), media = pages.flatMap(p => p.media), comments = pages.flatMap(p => p.comments), reactions = pages.flatMap(p => p.reactions), cards = pages.flatMap(p => p.cards);
  const slot = (s: string) => media.find(m => m.slot === s);
  const act = async (fn: () => Promise<unknown>) => { setError(''); try { await fn(); await client.invalidateQueries({ queryKey: key }); } catch (e) { setError(e instanceof Error ? e.message : 'Unable to save.'); } };
  const identity = first.identity;
  if (!identity) return <div className="personal-empty"><Lock /><h1>Profile unavailable</h1></div>;
  const extras = first.extras;
  const followerCount = (extras?.followers ?? 0) + followDelta;
  const toggleFollow = async () => {
    if (!viewer) { window.location.href = '/auth'; return; }
    if (!extras) return;
    if (following) { const { error: e } = await supabase.from('follows').delete().eq('follower_id', viewer).eq('followee_id', extras.profile_id); if (e) return toast.error(e.message); setFollowing(false); setFollowDelta(d => d - 1); }
    else { const { error: e } = await supabase.from('follows').insert({ follower_id: viewer, followee_id: extras.profile_id }); if (e) return toast.error(e.message); setFollowing(true); setFollowDelta(d => d + 1); }
  };
  const share = async () => {
    const url = `${window.location.origin}/@${identity.username}`;
    try { if (navigator.share) await navigator.share({ title: `@${identity.username} on PullBid Live`, url }); else { await navigator.clipboard.writeText(url); toast.success('Profile link copied'); } } catch { /* dismissed */ }
  };
  const avatar = slot('avatar');
  const photos = profilePhotos(media, posts);
  return <main className="personal-page personal-page--approved" data-profile-view="visitor">
    <section className="personal-masthead">
      <div className="personal-identity">
        <div className="personal-portrait">{avatar ? <VisitorMedia id={avatar.id} kind="image" viewer={viewer} /> : extras?.avatar_url ? <AvatarLightbox src={extras.avatar_url} username={identity.username} sizeClass="h-full w-full" className="rounded-[inherit]" /> : <span>{identity.display_name.slice(0, 1)}</span>}</div>
        <div className="personal-name"><h1>{identity.display_name}<em>.</em></h1><p>@{identity.username}</p><ProfileBadges userId={extras?.profile_id} className="mt-2" /></div>
        <p className="personal-bio">{identity.bio}</p>
        {extras && <div className="personal-stories"><StoryRail userId={extras.profile_id} /><StoryHighlights userId={extras.profile_id} /></div>}
        {extras ? <ProfileFollowCounts userId={extras.profile_id} followers={followerCount} following={extras.following} /> : <div className="personal-counts"><span><strong>—</strong> Followers</span><span><strong>—</strong> Following</span></div>}
        <div className="personal-identity-actions">
          {extras && viewer !== extras.profile_id && <Button onClick={() => void toggleFollow()} variant={following ? 'outline' : 'default'}>{following ? <><UserCheck />Following</> : <><UserPlus />Follow</>}</Button>}
          {extras && viewer && viewer !== extras.profile_id && <Button asChild variant="outline"><Link to="/messages/$userId" params={{ userId: extras.profile_id }}><MessageCircle />Message</Link></Button>}
          <Button variant="outline" onClick={() => void share()}><Share2 />Share</Button>
        </div>
      </div>
      <div className="personal-cover">{(['cover0', 'cover1', 'cover2'] as const).map(s => { const m = slot(s); return <div key={s} className="personal-candidate-panel">{m ? <VisitorMedia id={m.id} kind="image" viewer={viewer} /> : <div className="personal-empty"><Gem /></div>}</div>; })}<div className="personal-cover-caption"><span>COLLECTOR JOURNAL / 01</span><h2>Stories worth keeping.</h2></div></div>
    </section>
    {first.restricted && first.staff_gate && !staffView && <section className="mx-auto my-4 max-w-2xl rounded-xl border border-primary/40 bg-card p-4" data-testid="staff-access-gate">
      <h2 className="flex items-center gap-2 text-base font-semibold"><ShieldCheck className="h-5 w-5 text-primary" />Staff access to a private profile</h2>
      <p className="mt-1 text-sm text-muted-foreground">Write why you need to open this page (for example a report, dispute or support case). Your reason and this visit are recorded for the site owner.</p>
      <Textarea className="mt-3" aria-label="Reason for access" value={staffReason} maxLength={1000} onChange={e => setStaffReason(e.target.value)} placeholder="Reason for opening this private profile…" />
      <Button className="mt-3" disabled={staffBusy || staffReason.trim().length < 10} onClick={async () => { setStaffBusy(true); try { const res = await staffOpen({ data: { username, reason: staffReason.trim() } }); if (res.unavailable) toast.error('This profile is not available.'); else { setStaffView(res); toast.success(`Access recorded · visit #${res.visits}`); } } catch (e) { toast.error(e instanceof Error ? e.message : 'Access could not be recorded.'); } finally { setStaffBusy(false); } }}>Open with reason</Button>
      {staffReason.trim().length > 0 && staffReason.trim().length < 10 && <p className="mt-2 text-xs text-muted-foreground">Please write at least 10 characters.</p>}
    </section>}
    {staffView && <p className="mx-auto my-3 max-w-2xl rounded-lg border border-primary/40 bg-card px-3 py-2 text-sm" role="status"><ShieldCheck className="mr-1 inline h-4 w-4 text-primary" />Staff view · visit #{staffView.visits} to this profile is on record.</p>}
    <nav className="personal-tabs" aria-label="Personal profile sections">{PERSONAL_PROFILE_TABS.map((t, i) => <Button key={t} variant="ghost" className={tab === t ? 'active' : ''} aria-pressed={tab === t} onClick={() => setTab(t)}><span>0{i + 1}</span>{t}</Button>)}</nav>
    <div className="personal-body"><section className="personal-timeline">
      {tab === 'Posts' && <><div className="personal-section-heading"><h2>The latest chapter.</h2><span>{posts.length} stories</span></div><div className="personal-post-grid">{posts.map((p, i) => { const mine = reactions.some(r => r.post_id === p.id && r.mine); return <article id={`post-${p.id}`} key={p.id} className={`personal-post ${media.some(m => m.post_id === p.id) ? 'photo-story' : 'note-story'} ${p.collectible_id ? 'collectible-story' : ''} ${i === 0 ? 'lead-story' : ''}`}>
        <div className="personal-post-meta"><span>{p.pinned && <Pin size={13} />}{LABELS[p.audience]}</span></div><p className="personal-author">@{identity.username}<span>{new Date(p.created_at).toLocaleDateString()}</span></p><p className="personal-story-caption">{p.caption}</p>
        {p.collectible_id && <div className="personal-collectible-heading"><span className="personal-eyebrow">COLLECTOR SPOTLIGHT</span><h3>{cards.find(c => c.id === p.collectible_id)?.name ?? 'Private collectible'}</h3></div>}
        <div className="personal-post-media" data-media-count={media.filter(m => m.post_id === p.id).length}>{media.filter(m => m.post_id === p.id).map(m => <div key={m.id}><VisitorMedia id={m.id} kind={m.kind} viewer={viewer} />{m.kind === 'image' && m.post_id && <PhotoHeart source="personal" postId={m.post_id} photoId={m.id} />}</div>)}</div>
        {p.image_url && <><PersonalPhotoViewer src={p.image_url} alt="Feed photograph" caption={p.caption} /><PhotoHeart source="feed" postId={p.id} photoId={p.id} /></>}
        <SocialEngagement source={p.source} postId={p.id} allowComments={p.allow_comments} />

      </article>; })}{!posts.length && <div className="rounded-2xl border border-dashed border-border p-10 text-center"><Sparkles className="mx-auto h-8 w-8 text-primary" /><h3 className="mt-2 font-bold">No posts yet</h3><p className="text-sm text-muted-foreground">When @{identity.username} shares something, it'll show up here.</p></div>}</div><CommunityProfilePosts posts={first.communityPosts ?? []} username={identity.username} />{q.hasNextPage && <Button variant="outline" onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}>Load more stories</Button>}</>}
      {((tab === 'Photos' && !photos.length && !extras?.avatar_url || tab === 'Videos' && !media.some(m => m.slot === 'post' && m.kind === 'video')) || tab === 'Collectibles' && !posts.some(p => p.collectible_id) || tab === 'Activity' && first.activity_visible && !posts.length) && <div className="personal-empty"><Gem /><h3>No shared {tab.toLowerCase()} yet.</h3><p>Only content available to you appears here.</p></div>}
      {tab === 'About' && <section className="personal-about"><h2>The person behind the pulls.</h2><p>{identity.bio || 'No public biography.'}</p></section>}
      {(tab === 'Photos' || tab === 'Videos') && <div className="personal-gallery personal-photo-gallery">{tab === 'Photos' && !avatar && extras?.avatar_url && <article><PersonalPhotoViewer src={extras.avatar_url} alt="Profile picture" /></article>}{(tab === 'Photos' ? photos : media.filter(m => m.slot === 'post' && m.kind === 'video')).map(m => <article key={m.id}><VisitorMedia id={m.id} kind={m.kind} viewer={viewer} />{m.kind === 'image' && m.post_id && <PhotoHeart source="personal" postId={m.post_id} photoId={m.id} />}{m.post_id && <p className="p-3 text-sm">{posts.find(p => p.id === m.post_id)?.caption}</p>}</article>)}</div>}{tab === 'Photos' && posts.filter(p => p.source === 'feed' && p.image_url).map(p => <article key={p.id} className="personal-photo-gallery mt-3"><PersonalPhotoViewer src={p.image_url ?? ''} alt="Feed photograph" caption={p.caption} /><PhotoHeart source="feed" postId={p.id} photoId={p.id} /><SocialEngagement source="feed" postId={p.id} allowComments={p.allow_comments} /></article>)}
      {tab === 'Collectibles' && <div className="personal-gallery">{posts.filter(p => p.collectible_id).map(p => <article key={p.id}><Gem /><h3>{cards.find(c => c.id === p.collectible_id)?.name ?? 'Private collectible'}</h3><p>{p.caption}</p></article>)}</div>}
      {tab === 'Activity' && !first.activity_visible && <div className="personal-empty"><Lock /><h3>Activity is private.</h3><p>This member chose who can see their activity.</p></div>}
      {tab === 'Activity' && first.activity_visible && posts.map(p => <p key={p.id} className="personal-activity">Shared a story · {new Date(p.created_at).toLocaleDateString()}</p>)}
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </section><aside className="personal-aside"><span className="personal-eyebrow">ABOUT</span><h3>The collector.</h3><p>{identity.bio || "No public biography."}</p>{media.some(m => m.slot === "post" && m.kind === "image") && <><h3>Photographs.</h3><div className="personal-sidebar-photos">{media.filter(m => m.slot === "post" && m.kind === "image").slice(0, 3).map(m => <VisitorMedia key={m.id} id={m.id} kind={m.kind} viewer={viewer} />)}</div></>}{extras?.has_store && <div className="personal-separate-links"><Button asChild><Link to="/seller/$username" params={{ username }}>Open store →</Link></Button></div>}</aside></div>
  </main>;
}
