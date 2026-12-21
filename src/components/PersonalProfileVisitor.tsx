import { ProfileSocialLinks } from '@/components/ProfileSocialLinks';
import { personalLookProps } from '@/lib/personalAppearance';
import { PostTime } from "@/components/PageKit";
import { AutoLoadMore } from "@/components/AutoLoadMore";
import { ProfileAboutExtras } from './ProfileAboutExtras';
import { ProfileVault } from '@/components/ProfileVault';
import { ProfileVideos } from '@/components/reels/ProfileVideos';
import { FeedVideoItem } from './FeedPhotoItem';
import { ProfilePostHeader } from './ProfilePostHeader';
import { ActivityCard, MerchandiseGroupCard, VaultGroupCard } from './CompactAnnouncement';
import { groupProfileActivity } from '@/lib/communityActivity';
import { isFeedVideoUrl } from '@/lib/feedVideo';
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
import { type PersonalProfileTab } from '@/lib/personalProfilePreview';
import { ProfileSections } from './ProfileSections';
import { ProfileSharePanel } from './ProfileSharePanel';
import { tx, useTxLanguage } from '@/lib/phase2Text';
import { Sheet, SheetContent, SheetTitle, SheetDescription } from './ui/sheet';
import { StaffAccessBanner, StaffAccessForm, StaffAccessSessionProvider, useStaffAccessKeepAlive, type StaffAccess } from './security/StaffAccessGate';
import { accessDeniedText, accessEndedText } from '@/lib/staffAccess';
import { loadPersonalVisitor, interactPersonalVisitor, staffOpenPrivateProfile } from '@/lib/personalProfileVisitor.functions';
import { CommunityProfilePosts } from '@/components/CommunityProfilePosts';
import { ProfileReposts } from './PostShare';
import { AvatarLightbox } from '@/components/AvatarLightbox';
import { ActivityDot } from '@/components/ActivityDot';
import { PersonalPhotoViewer } from './PersonalPhotoViewer';
import { mediaKindLabel } from './MediaCaption';
import { profilePhotos } from '@/lib/personalPhotoPrivacy';
import { isPersonalPhotoPost, mergeGalleryRecords, photoKey } from '@/lib/photoGallery';
import { GalleryImage, ProfilePhotoGallery, type GalleryPhoto } from './ProfilePhotoGallery';
import { StoryRail } from './StoryRail';
import { PersonalVisitorMedia as VisitorMedia } from './PersonalVisitorMedia';
import { StoryHighlights } from './StoryHighlights';
import { wallpaperCss } from '@/lib/pageWallpaper';
import { WallpaperBackdrop } from './WallpaperBackdrop';

const LABELS: Record<string, string> = { public: 'Public', followers: 'Followers', friends: 'Close friends', only_me: 'Only me' };
/**
 * staffPortal: set only by the Staff Portal's member profile screen. Ordinary profile pages never set it, so a staff
 * member browsing normally sees exactly what any member sees and is never offered the staff authorization form.
 */
export function PersonalProfileVisitor(props: { username: string; staffPortal?: boolean }) {
  const [session, setSession] = useState<string | null>(null);
  return <StaffAccessSessionProvider value={props.staffPortal ? session : null}><VisitorProfile {...props} onStaffSession={setSession} /></StaffAccessSessionProvider>;
}
function VisitorProfile({ username, staffPortal = false, onStaffSession }: { username: string; staffPortal?: boolean; onStaffSession: (session: string | null) => void }) {
  useTxLanguage();
  const { session } = useAuth();
  const viewer = session?.user.id;
  const load = useServerFn(loadPersonalVisitor), interact = useServerFn(interactPersonalVisitor), staffOpen = useServerFn(staffOpenPrivateProfile);
  type StaffView = Awaited<ReturnType<typeof staffOpenPrivateProfile>>;
  const [staffView, setStaffView] = useState<StaffView | null>(null);
  const [staffAccess, setStaffAccess] = useState<StaffAccess | null>(null);
  const [staffNote, setStaffNote] = useState<{ error?: string; ended?: string }>({});
  const [staffBusy, setStaffBusy] = useState(false);
  const staffSession = staffPortal ? staffAccess?.session ?? null : null;
  useEffect(() => { onStaffSession(staffSession); return () => onStaffSession(null); }, [staffSession, onStaffSession]);
  // The server decides when access ends; the profile is taken off the screen the moment it says so.
  useStaffAccessKeepAlive(staffAccess, (next, endedBecause) => {
    setStaffAccess(next);
    if (!next) { setStaffView(null); setStaffNote({ ended: accessEndedText(endedBecause) }); }
  });
  const client = useQueryClient();
  const key = ['personal-visitor', viewer ?? 'guest', username];
  const q = useInfiniteQuery({ queryKey: key, initialPageParam: 0, queryFn: ({ pageParam }) => load({ data: { username, cursor: pageParam } }), getNextPageParam: last => last.nextCursor ?? undefined, staleTime: 30_000, retry: false });
  const [tab, setTab] = useState<PersonalProfileTab>('Posts');
  const [open, setOpen] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [following, setFollowing] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [followDelta, setFollowDelta] = useState(0);
  useEffect(() => { setOpen(null); setComment(''); setError(''); setTab('Posts'); setStaffView(null); setStaffAccess(null); setStaffNote({}); setSharing(false); }, [viewer, username]);
  const ownerId = q.data?.pages[0]?.extras?.profile_id;
  useEffect(() => {
    setFollowDelta(0);
    if (!viewer || !ownerId || viewer === ownerId) { setFollowing(false); return; }
    void supabase.from('follows').select('follower_id').eq('follower_id', viewer).eq('followee_id', ownerId).maybeSingle().then(({ data }) => setFollowing(!!data));
  }, [viewer, ownerId]);
  if (q.isPending) return <div className="personal-empty" role="status" aria-live="polite">Opening personal profile…</div>;
  if (q.isError) return <div className="personal-empty" role="alert"><Lock /><h1>Profile couldn’t load</h1><p>Something went wrong. Please try again.</p><Button onClick={() => q.refetch()}>Try again</Button></div>;
  const first = (staffPortal ? staffView : null) ?? q.data.pages[0];
  if (!first || first.unavailable) return <div className="personal-empty" data-profile-state="unavailable"><Lock /><h1>This profile isn’t available to you.</h1><p>It may be private, or it may not exist.</p><Button asChild variant="outline"><Link to="/">Back to PullBid Live</Link></Button></div>;
  // Private profile, staff viewer, no recorded reason yet: a locked placeholder. Nothing about the member was sent to this browser.
  if (staffPortal && first.restricted && !staffView) return <main className="personal-page personal-page--approved" data-profile-view="staff-locked" data-testid="staff-locked-profile">
    <section className="mx-auto w-full max-w-2xl px-4 py-8">
      <div aria-hidden className="pointer-events-none select-none rounded-2xl border border-border bg-card p-5 blur-sm">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4"><div className="h-20 w-20 rounded-full bg-muted" /><div className="space-y-2"><div className="h-5 w-40 rounded bg-muted" /><div className="h-3 w-24 rounded bg-muted" /><div className="h-3 w-56 max-w-full rounded bg-muted" /></div></div>
        <div className="mt-5 grid grid-cols-3 gap-2">{[0, 1, 2, 3, 4, 5].map(i => <div key={i} className="aspect-square rounded-lg bg-muted" />)}</div>
      </div>
      <h1 className="mt-5 flex items-center gap-2 text-xl font-bold"><Lock className="h-5 w-5 text-primary" aria-hidden />@{first.identity?.username ?? username} — private profile, locked</h1>
      <p className="mt-1 text-sm text-muted-foreground">The picture, cover, bio, badges, followers, posts, Stories, Reels and Vault of this member stay hidden and are not loaded until your access is authorized and recorded.</p>
      <div className="mt-4"><StaffAccessForm title="Staff access to a private profile" busy={staffBusy} error={staffNote.error ?? null} ended={staffNote.ended ?? null}
        about={<>Write why you need to open this profile (for example a report, dispute or support case). Your reason, the time and this visit are recorded for the site owner, including refused attempts.</>}
        onSubmit={async (reason) => {
          setStaffBusy(true); setStaffNote({});
          try {
            const res = await staffOpen({ data: { username, reason } });
            if (res.denied) setStaffNote({ error: accessDeniedText(res.denied) });
            else if (res.unavailable || !res.session || !res.expiresAt) setStaffNote({ error: 'This profile is not available.' });
            else { setStaffView(res); setStaffAccess({ session: res.session, expiresAt: res.expiresAt }); toast.success(`Access granted and recorded · visit #${res.visits}`); }
          } catch (e) { setStaffNote({ error: e instanceof Error ? e.message : 'Access could not be recorded, so the profile stays locked.' }); }
          finally { setStaffBusy(false); }
        }} /></div>
      <Button asChild variant="outline" className="mt-4"><Link to="/">Back to PullBid Live</Link></Button>
    </section>
  </main>;
  const pages = staffPortal && staffView ? [staffView] : q.data.pages.filter(p => !p.unavailable);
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
  const avatar = slot('avatar');
  // The same published design the owner sees: layout, cover position and every studio setting.
  const lookProps = personalLookProps(first.look ?? null);
  const photos = profilePhotos(media, posts);
  const album = first.pictureAlbum ?? [];
  // One Photos gallery: the picture in use, earlier pictures, photos from posts and photos posted to Community.
  // Vault, trade and product announcements are never Photos; every picture is still authorized where it is loaded.
  const gallery: GalleryPhoto[] = mergeGalleryRecords<GalleryPhoto>([
    ...(!avatar && extras?.avatar_url ? [{ key: photoKey({ url: extras.avatar_url }), uses: ['profile_picture' as const], inUse: ['profile_picture' as const], date: null, hidden: false, actions: [], image: (mode: 'thumb' | 'full') => <GalleryImage src={extras.avatar_url ?? ''} alt="Profile picture" mode={mode} />, engagement: first.avatarPostId ? { source: 'feed' as const, postId: first.avatarPostId, allowComments: true } : null }] : []),
    ...album.map(a => ({ key: photoKey({ url: a.url }), uses: [a.kind], inUse: [], date: a.uploaded_at, hidden: false, actions: [], image: (mode: 'thumb' | 'full') => <GalleryImage src={a.url} alt={`Earlier ${mediaKindLabel(a.kind).toLowerCase()}`} mode={mode} />, engagement: a.post_id ? { source: 'feed' as const, postId: a.post_id, allowComments: true } : null })),
    ...photos.map(m => { const post = posts.find(p => p.id === m.post_id); const use = m.slot === 'avatar' ? 'profile_picture' as const : m.slot.startsWith('cover') ? 'cover_photo' as const : 'uploaded' as const; return { key: photoKey({ mediaId: m.id }), uses: [use], inUse: use === 'uploaded' ? [] : [use], date: m.created_at ?? post?.created_at ?? null, hidden: false, actions: [], caption: post?.caption ?? null, image: (mode: 'thumb' | 'full') => <VisitorMedia key={`${m.id}:${mode}`} id={m.id} kind="image" viewer={viewer}>{url => <GalleryImage src={url} alt="Profile photograph" mode={mode} />}</VisitorMedia>, engagement: m.post_id && post ? { source: 'personal' as const, postId: m.post_id, photoId: m.id, allowComments: post.allow_comments } : use === 'profile_picture' && first.avatarPostId ? { source: 'feed' as const, postId: first.avatarPostId, allowComments: true } : null }; }),
    ...posts.filter(p => p.source === 'feed' && isPersonalPhotoPost(p)).map(p => ({ key: photoKey({ url: p.image_url ?? '' }), uses: ['uploaded' as const], inUse: [], date: p.created_at, hidden: false, actions: [], caption: p.caption, image: (mode: 'thumb' | 'full') => <GalleryImage src={p.image_url ?? ''} alt="Feed photograph" mode={mode} />, engagement: { source: 'feed' as const, postId: p.id, photoId: p.id, allowComments: p.allow_comments } })),
  ]);
  // Under every enlarged picture: the owner's name, what the picture is and, when it is known, when it was added.
  const metaFor = (m: { slot: string; created_at?: string | null }) => ({ username: identity.username, kind: m.slot === 'avatar' ? 'profile_picture' as const : m.slot.startsWith('cover') ? 'cover_photo' as const : 'photo' as const, date: m.created_at ?? null });
  return <main className="personal-page personal-page--approved wallpaper-page" data-profile-view="visitor" data-personal-layout={extras?.layout ?? "classic"} {...lookProps.attrs} style={{ ["--profile-focal" as string]: `${extras?.cover_position ?? 50}%`, ...lookProps.style, ...(first.wallpaper ? wallpaperCss(first.wallpaper) : {}) }}>
    {extras?.profile_id && <WallpaperBackdrop design={first.wallpaper ?? null} ownerId={extras.profile_id} scope="personal" />}
    <section className="personal-masthead">
      <div className="personal-identity">
        <div className="personal-portrait">{avatar ? <VisitorMedia id={avatar.id} kind="image" viewer={viewer} meta={metaFor(avatar)} postId={first.avatarPostId} /> : extras?.avatar_url ? <AvatarLightbox src={extras.avatar_url} username={identity.username} sizeClass="h-full w-full" className="rounded-[inherit]" /> : <span>{identity.display_name.slice(0, 1)}</span>}<div className="pointer-events-none absolute bottom-0 right-0 size-12"><ActivityDot userId={extras?.profile_id} /></div></div>
        <div className="personal-name"><h1>{identity.display_name}<em>.</em></h1><p>@{identity.username}</p><ProfileBadges userId={extras?.profile_id} className="mt-2" /></div>
        <p className="personal-bio">{identity.bio}</p><ProfileSocialLinks links={identity.social_links} className="mt-2" />
        {extras && <div className="personal-stories"><StoryRail userId={extras.profile_id} /><StoryHighlights userId={extras.profile_id} /></div>}
        {extras ? <ProfileFollowCounts userId={extras.profile_id} followers={followerCount} following={extras.following} /> : <div className="personal-counts"><span><strong>—</strong> Followers</span><span><strong>—</strong> Following</span></div>}
        <div className="personal-identity-actions">
          {extras && viewer !== extras.profile_id && <Button onClick={() => void toggleFollow()} variant={following ? 'outline' : 'default'}>{following ? <><UserCheck />Following</> : <><UserPlus />Follow</>}</Button>}
          {extras && viewer && viewer !== extras.profile_id && <Button asChild variant="outline"><Link to="/messages/$userId" params={{ userId: extras.profile_id }}><MessageCircle />Message</Link></Button>}
          <Button variant="outline" onClick={() => setSharing(true)}><Share2 />{tx('Share profile')}</Button>
        </div>
      </div>
      <div className="personal-cover">{(['cover0', 'cover1', 'cover2'] as const).map(s => { const m = slot(s); return <div key={s} className="personal-candidate-panel">{m ? <VisitorMedia id={m.id} kind="image" viewer={viewer} meta={metaFor(m)} /> : <div className="personal-empty"><Gem /></div>}</div>; })}<div className="personal-cover-caption"><span>COLLECTOR JOURNAL / 01</span><h2>Stories worth keeping.</h2></div></div>
    </section>
    {staffPortal && staffView && staffAccess && <div className="my-3 px-3"><StaffAccessBanner access={staffAccess} label={`Staff view · visit #${staffView.visits}.`} onLocked={() => { setStaffAccess(null); setStaffView(null); setStaffNote({ ended: accessEndedText('manual') }); }} /></div>}
    <ProfileSections value={tab} onChange={setTab} />
    <div className="personal-body"><section className="personal-timeline">
      {tab === 'Posts' && <><div className="personal-section-heading"><h2>Latest posts</h2><span>{posts.length} stories</span></div>{ownerId && <ProfileReposts userId={ownerId} />}<div className="personal-post-grid">{groupProfileActivity(posts.map(p => ({ ...p, user_id: ownerId ?? '', username: identity.username }))).map((item) => { if (item.type === 'vault') return <div id={`post-${item.group.anchor.id}`} key={item.group.anchor.id}><VaultGroupCard group={item.group} audience="Public" /></div>; if (item.type === 'merchandise') return <div id={`post-${item.group.anchor.id}`} key={item.group.anchor.id}><MerchandiseGroupCard group={item.group} audience="Public" /></div>; const p = item.post; if (p.activity_kind) return <div id={`post-${p.id}`} key={p.id}><ActivityCard post={p} audience={LABELS[p.audience]} /></div>; return <article id={`post-${p.id}`} key={p.id} className={`personal-post ${media.some(m => m.post_id === p.id) ? 'photo-story' : 'note-story'} ${p.collectible_id ? 'collectible-story' : ''}`}>
        <div className="personal-post-head"><ProfilePostHeader userId={ownerId} username={identity.username} iso={p.created_at} audience={LABELS[p.audience]} pinned={p.pinned} /></div>{p.caption && <p className="personal-story-caption">{p.caption}</p>}
        {p.collectible_id && <div className="personal-collectible-heading"><span className="personal-eyebrow">COLLECTOR SPOTLIGHT</span><h3>{cards.find(c => c.id === p.collectible_id)?.name ?? 'Private collectible'}</h3></div>}
        <div className="personal-post-media" data-media-count={media.filter(m => m.post_id === p.id).length}>{media.filter(m => m.post_id === p.id).map(m => <div key={m.id}><VisitorMedia id={m.id} kind={m.kind} viewer={viewer} post={{ username: identity.username, userId: ownerId, date: p.created_at, caption: p.caption, engagement: { source: 'personal', postId: p.id, photoId: m.id, allowComments: p.allow_comments } }} />{m.kind === 'image' && m.post_id && <PhotoHeart source="personal" postId={m.post_id} photoId={m.id} />}</div>)}</div>
        {p.image_url && (isFeedVideoUrl(p.image_url) ? <FeedVideoItem src={p.image_url} caption={p.caption} /> : <><PersonalPhotoViewer src={p.image_url} alt="Feed photograph" caption={p.caption} post={{ username: identity.username, userId: ownerId, date: p.created_at, caption: p.caption, engagement: { source: 'feed', postId: p.id, photoId: p.id, allowComments: p.allow_comments } }} /><PhotoHeart source="feed" postId={p.id} photoId={p.id} /></>)}
        <SocialEngagement source={p.source} postId={p.id} allowComments={p.allow_comments} />

      </article>; })}{!posts.length && <div className="rounded-2xl border border-dashed border-border p-10 text-center"><Sparkles className="mx-auto h-8 w-8 text-primary" /><h3 className="mt-2 font-bold">No posts yet</h3><p className="text-sm text-muted-foreground">When @{identity.username} shares something, it'll show up here.</p></div>}</div><CommunityProfilePosts posts={first.communityPosts ?? []} username={identity.username} userId={ownerId} /><AutoLoadMore hasMore={!!q.hasNextPage} loading={q.isFetchingNextPage} onLoad={() => q.fetchNextPage()} label="Loading more posts…" /></>}
      {(tab === 'Collectibles' && !posts.some(p => p.collectible_id) || tab === 'Activity' && first.activity_visible && !posts.length) && <div className="personal-empty"><Gem /><h3>No shared {tab.toLowerCase()} yet.</h3><p>Only content available to you appears here.</p></div>}
      {tab === 'Stories' && (extras ? <><div className="personal-section-heading"><h2>{tx('Stories')}</h2></div><StoryHighlights userId={extras.profile_id} grid /></> : <div className="personal-empty"><h3>{tx('No saved Stories yet.')}</h3></div>)}
      {tab === 'Vault' && <ProfileVault username={username} viewerId={viewer ?? null} />}
      {tab === 'About' && <section className="personal-about"><h2>The person behind the pulls.</h2><p>{identity.bio || 'No public biography.'}</p>{extras && <ProfileAboutExtras userId={extras.profile_id} username={identity.username} hasStore={extras.has_store} shopName={extras.shop_name} joined={extras.joined} />}</section>}
      {tab === 'Videos' && extras && <ProfileVideos mine={false} header={false} userId={extras.profile_id} username={identity.username} viewer={viewer} videos={media.filter(m => m.slot === 'post' && m.kind === 'video').flatMap(m => { if (!m.post_id) return []; const p = posts.find(p => p.id === m.post_id); return [{ mediaId: m.id, postId: m.post_id, caption: p?.caption ?? '', createdAt: p?.created_at ?? '', allowComments: p?.allow_comments !== false }]; })} />}
      {tab === 'Photos' && <ProfilePhotoGallery photos={gallery} username={identity.username} empty={<><h3>No shared photos yet.</h3><p>Only content available to you appears here.</p></>} />}
      {tab === 'Collectibles' && <div className="personal-gallery">{posts.filter(p => p.collectible_id).map(p => <article key={p.id}><Gem /><h3>{cards.find(c => c.id === p.collectible_id)?.name ?? 'Private collectible'}</h3><p>{p.caption}</p></article>)}</div>}
      {tab === 'Activity' && !first.activity_visible && <div className="personal-empty"><Lock /><h3>Activity is private.</h3><p>This member chose who can see their activity.</p></div>}
      {tab === 'Activity' && first.activity_visible && posts.map(p => <p key={p.id} className="personal-activity">Shared a story · <PostTime iso={p.created_at} /></p>)}
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </section><aside className="personal-aside"><span className="personal-eyebrow">ABOUT</span><h3>The collector.</h3><p>{identity.bio || "No public biography."}</p>{media.some(m => m.slot === "post" && m.kind === "image") && <><h3>Photographs.</h3><div className="personal-sidebar-photos">{media.filter(m => m.slot === "post" && m.kind === "image").slice(0, 3).map(m => { const p = posts.find(x => x.id === m.post_id); return <VisitorMedia key={m.id} id={m.id} kind={m.kind} viewer={viewer} post={{ username: identity.username, userId: ownerId, date: p?.created_at ?? null, caption: p?.caption ?? null, engagement: p ? { source: 'personal', postId: p.id, photoId: m.id, allowComments: p.allow_comments } : null }} />; })}</div></>}{extras?.has_store && <div className="personal-separate-links"><Button asChild><Link to="/seller/$username" params={{ username }}>Open store →</Link></Button></div>}</aside></div>
    <Sheet open={sharing} onOpenChange={setSharing}><SheetContent side="bottom" className="max-h-[90dvh] overflow-auto"><SheetTitle>{tx('Share profile')}</SheetTitle><SheetDescription>@{identity.username}</SheetDescription><ProfileSharePanel key={`${viewer ?? 'guest'}:${identity.username}`} username={identity.username} /></SheetContent></Sheet>
  </main>;
}
