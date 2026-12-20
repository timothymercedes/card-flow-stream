import { personalLookProps } from '@/lib/personalAppearance';
import { StorageImage } from '@/components/StorageMedia';
import { PostTime } from "@/components/PageKit";
import { ProfileVault } from '@/components/ProfileVault';
import { SocialEngagement, PhotoHeart } from "./SocialEngagement";
import { isFeedVideoUrl, FEED_VIDEO_ACCEPT, feedVideoExtension, feedVideoFileProblem, feedVideoPath } from '@/lib/feedVideo';
import { makeReelPoster } from '@/lib/reelPoster';
import { publishFeedGif } from '@/lib/feedGif.functions';
import { GifPicker, GifMessage } from '@/components/messaging/GifPicker';
import { gifMessage } from '@/lib/gifs';
import { UPLOAD_FINISHED_EVENT } from '@/lib/uploads';
import { managedStorageUpload, queueFeedVideo } from '@/lib/uploadTasks';
import { compressStoryImage } from '@/lib/storyUpload';
import { MAX_POST_PHOTOS, POST_PHOTO_BUCKET, POST_PHOTO_TYPES, postPhotoPath, postPhotoProblem } from '@/lib/personalPostPhoto';
import { publishPersonalPhotoPost } from '@/lib/personalPostPhoto.functions';
import { ProfileBadges } from "@/components/ProfileBadges";
import { ProfileFollowCounts } from '@/components/ProfileFollowCounts';
import { StoryRail } from '@/components/StoryRail';
import { CommunityProfilePosts } from '@/components/CommunityProfilePosts';
import { StoryHighlights } from '@/components/StoryHighlights';
import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Pencil, Settings, Gem, Video, ImagePlus, Sparkles, MessageCircle, Pin, Trash2, Lock, Share2, Palette, FileText, MoreHorizontal, Eye, Store, BarChart3, Repeat, Radio } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { MetricCard } from '@/components/PageKit';
import { ProfileOwnerAnalytics } from '@/components/ProfileOwnerAnalytics';
import { AppShell } from '@/components/AppShell';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Paintbrush, UserRound, ShieldCheck, Bell, SlidersHorizontal, MonitorSmartphone, Crown } from 'lucide-react';
import { useStaffRoles } from '@/components/admin/ManagementShell';
import { type PersonalProfileTab } from '@/lib/personalProfilePreview';
import { ProfileSections } from './ProfileSections';
import { ProfileAboutExtras } from './ProfileAboutExtras';
import { ProfileSharePanel } from './ProfileSharePanel';
import { profileSectionLabel } from '@/lib/profileSections';
import { tx, useTxLanguage } from '@/lib/phase2Text';
import { candidateIdentity, identityProblem, candidatePost, candidateMediaPost, candidatePostLink, POST_NEEDS_CONTENT } from '@/lib/personalProfileCandidate';
import { ProfileSocialLinks } from '@/components/ProfileSocialLinks';
import { emptyLinkFields, fieldsToLinks, linkFields, personalLinksProblem } from '@/lib/personalSocialLinks';
import { SOCIAL_LABEL, SOCIAL_PLATFORMS } from '@/lib/siteContent';
import { loadPersonalCandidate, savePersonalSocialLinks, savePersonalIdentity, savePersonalPost, controlPersonalPost, changePersonalComment, savePersonalActivityAudience, removePersonalPostPhoto } from '@/lib/personalProfileCandidate.functions';
import { PersonalCandidateMedia } from './PersonalCandidateMedia';
import { ProfileReposts } from './PostShare';
import { PersonalProfileVisitor } from './PersonalProfileVisitor';
import { loadPersonalVisitor } from '@/lib/personalProfileVisitor.functions';
import { PersonalDesignStudio } from './PersonalDesignStudio';
import { PersonalImageEditor } from './PersonalImageEditor';
import { toast } from 'sonner';
import { MemberMediaHistory } from '@/components/MemberMediaHistory';
import { ProfileVideos } from '@/components/reels/ProfileVideos';
import { deleteReelPost } from '@/lib/reelPublish.functions';
import { reelRatingFromPath } from '@/lib/reelCreator';
import { profilePhotos, PHOTO_PRIVACY_SETUP } from '@/lib/personalPhotoPrivacy';
import { savePersonalPhotoPrivacy } from '@/lib/personalPhotoPrivacy.functions';
import { usePersonalDialogViewport } from '@/hooks/usePersonalDialogViewport';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { personalCoverMode, PERSONAL_COVER_SLOTS } from '@/lib/personalCover';
import { PersonalPhotoPreviews } from './PersonalPhotoPreviews';
import { PersonalPhotoViewer } from './PersonalPhotoViewer';
import { FeedProfilePosts } from './FeedProfilePosts';
import { ProfilePostHeader } from './ProfilePostHeader';
import { ProfilePhotoOwnerActions } from './ProfilePhotoOwnerActions';
import { profilePostSummary } from '@/lib/profilePostSummary';
import { wallpaperCss } from '@/lib/pageWallpaper';
import { WallpaperBackdrop } from './WallpaperBackdrop';

const LABELS = { public: 'Public', followers: 'Followers', friends: 'Close friends', only_me: 'Only me' };
type Audience = keyof typeof LABELS;
/** One editor, four sections. Each section saves its own part and the profile updates everywhere at once. */
const EDITOR_SECTIONS = [['Edit profile', 'Name and bio', Pencil], ['Profile picture', 'Profile photo', Camera], ['Cover photo', 'Cover photo', ImagePlus], ['Personal Design Studio', 'Design and background', Palette]] as const;

export function PersonalProfileCandidate({ username }: { username?: string }) {
  useTxLanguage();
  const { session, profile } = useAuth();
  // Only the Owner is offered the website editor; the editor itself checks the Owner and the staff code again.
  const siteOwner = useStaffRoles().roles.includes('owner');
  const viewer = session?.user.id;
  // Skip the owner load entirely when the signed-in user is clearly visiting someone else.
  const ownName = (profile?.username ?? '').toLowerCase();
  // Aliases can differ from the account username; the authenticated server decides ownership.
  const client = useQueryClient();
  const fetch = useServerFn(loadPersonalCandidate), saveIdentity = useServerFn(savePersonalIdentity), saveLinks = useServerFn(savePersonalSocialLinks), savePost = useServerFn(savePersonalPost), control = useServerFn(controlPersonalPost), commentAction = useServerFn(changePersonalComment), publishPhotos = useServerFn(publishPersonalPhotoPost), removeReel = useServerFn(deleteReelPost), savePhotoPrivacy = useServerFn(savePersonalPhotoPrivacy);
  const key = ['personal-candidate', viewer, username];
  const query = useQuery({ queryKey: key, queryFn: () => fetch({ data: { username } }), enabled: !!viewer, staleTime: 30_000 });
  // Someone else's profile: its visitor view is requested at the same moment as the owner check, not after the
  // check has answered. The server still decides ownership; a member opening their own page under another name
  // simply does not use this answer.
  const loadVisitor = useServerFn(loadPersonalVisitor);
  useEffect(() => {
    if (!viewer || !username || !ownName || ownName === username) return;
    void client.prefetchInfiniteQuery({ queryKey: ['personal-visitor', viewer, username], initialPageParam: 0, queryFn: ({ pageParam }) => loadVisitor({ data: { username, cursor: pageParam } }), staleTime: 30_000 });
  }, [viewer, username, ownName, client, loadVisitor]);
  const [tab, setTab] = useState<PersonalProfileTab>('Posts');
  const [dialog, setDialog] = useState<string | null>(null);
  const dialogRef = usePersonalDialogViewport(!!dialog);
  const viewerRef = useRef(viewer); viewerRef.current = viewer;
  const [editId, setEditId] = useState<string | undefined>();
  const [fields, setFields] = useState({ username: '', display_name: '', bio: '', audience: 'only_me' as Audience });
  const [links, setLinks] = useState(emptyLinkFields);
  const [caption, setCaption] = useState('');
  const [gifId, setGifId] = useState<string | null>(null);
  const gifPostId = useRef<string | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const publishGif = useServerFn(publishFeedGif);
  const removePhoto = useServerFn(removePersonalPostPhoto);
  const [audience, setAudience] = useState<Audience>('only_me');
  const [cardId, setCardId] = useState<string | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [publicLook, setPublicLook] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => { setDialog(null); setPublicLook(false); setFiles([]); setCaption(''); setComment(''); setError(''); setNotice(''); setTab('Posts'); setBusy(false); }, [viewer, username]);
  const model = query.data;
  const identity = model?.identity;
  const owner = !!viewer && !!model && !model.unavailable;
  const counts = useQuery({ queryKey: ['personal-follow-counts', viewer], enabled: owner, queryFn: async () => {
    if (!viewer) throw new Error('Unavailable');
    const [followers, following] = await Promise.all([
      supabase.from('follows').select('follower_id', { count: 'exact', head: true }).eq('followee_id', viewer),
      supabase.from('follows').select('followee_id', { count: 'exact', head: true }).eq('follower_id', viewer),
    ]);
    if (followers.error || following.error) throw new Error('Follow counts unavailable');
    return { followers: followers.count, following: following.count };
  } });
  const look = useQuery({queryKey:['personal-look',viewer],enabled:owner,queryFn:async()=>{if(!viewer)throw new Error('Unavailable');const {data,error}=await supabase.from('profiles').select('profile_layout,profile_cover_position').eq('id',viewer).single();if(error)throw error;return data;}});
  const refresh = async () => { window.dispatchEvent(new Event('community-posts-changed')); await Promise.all([client.invalidateQueries({ queryKey: key }), client.invalidateQueries({ queryKey: ['personal-look',viewer] }), ...['feed-profile-posts', 'post-share', 'post-reposts'].map(name => client.invalidateQueries({ queryKey: [name] }))]); };
  // A profile picture or cover saved in the background shows here as soon as it is finished.
  useEffect(() => {
    const done = (e: Event) => { const kind = (e as CustomEvent<{ kind?: string }>).detail?.kind; if (kind === 'avatar' || kind === 'cover') void refresh(); };
    window.addEventListener(UPLOAD_FINISHED_EVENT, done);
    return () => window.removeEventListener(UPLOAD_FINISHED_EVENT, done);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer, username]);
  const saveActivityAudience = useServerFn(savePersonalActivityAudience);
  const run = async (task: () => Promise<unknown>) => { const current = viewer; setBusy(true); setError(''); try { await task(); if(viewerRef.current===current) await refresh(); } catch (e) { if(viewerRef.current===current) setError(e instanceof Error ? e.message : 'Unable to save.'); } finally { if(viewerRef.current===current) setBusy(false); } };
  const [studioOpened, setStudioOpened] = useState(false);
  const editorSection = EDITOR_SECTIONS.some(([key]) => key === dialog);
  useEffect(() => { if (!dialog) setStudioOpened(false); else if (dialog === 'Personal Design Studio') setStudioOpened(true); }, [dialog]);
  const openIdentity = () => { setFields({ username: identity?.username ?? '', display_name: identity?.display_name ?? '', bio: identity?.bio ?? '', audience: identity?.audience as Audience ?? 'only_me' }); setLinks(linkFields(identity?.social_links ?? [])); setDialog('Edit profile'); setError(''); };
  const openAbout = () => { openIdentity(); setDialog('Edit About'); };
  const openPost = (id?: string) => { const p = model?.posts.find(p => p.id === id); setEditId(id); setCaption(p?.caption ?? ''); setAudience(p?.audience as Audience ?? 'only_me'); setCardId(p?.collectible_id ?? null); setFiles([]); setGifId(null); gifPostId.current = null; setVideo(null); setDialog('Post'); setError(''); };
  // Photos go to the member's own private folder, where nobody can open them, and are attached to the
  // post only after the server has checked every one. Nothing is posted when a photo is refused.
  const submitPost = async () => {
    const fields = { id: editId, caption, audience, collectible_id: cardId };
    // A GIF or a regular video is a Community post: it shows in Community and on this profile, publicly.
    if (!editId && gifId) { gifPostId.current ??= crypto.randomUUID(); await publishGif({ data: { id: gifPostId.current, gifId, caption: caption.trim().slice(0, 4800), allowComments: true } }); return 'Post published.'; }
    if (!editId && video) {
      if (!viewer) throw new Error('Sign in to post.');
      const problem = feedVideoFileProblem(video); if (problem) throw new Error(problem);
      const extension = feedVideoExtension(video.type); if (!extension) throw new Error('Choose an MP4, MOV or WebM video.');
      const frame = await makeReelPoster(video).catch(() => null);
      queueFeedVideo({ userId: viewer, video, poster: frame?.blob ?? null, path: feedVideoPath(viewer, crypto.randomUUID(), extension), caption: caption.trim(), allowComments: true });
      return "Your video is uploading. You can keep browsing — we'll tell you when it's posted.";
    }
    if (!files.length) { const holdsMedia = !!editId && media.some(m => m.post_id === editId); if (!caption.trim() && !holdsMedia) throw new Error(POST_NEEDS_CONTENT); await savePost({ data: (holdsMedia ? candidateMediaPost : candidatePost).parse(fields) }); return; }
    await publishFiles(files, fields, editId ? media.filter(m => m.post_id === editId && m.kind === 'image').length : 0);
  };
  /** Uploads photos and attaches them to a new post or the post being edited; nothing is posted if any upload fails. */
  const publishFiles = async (files: File[], fields: { id: string | null | undefined; caption: string; audience: Audience; collectible_id: string | null }, alreadyOnPost: number) => {
    const current = viewer; if (!current) throw new Error('Sign in to post.');
    const problem = postPhotoProblem(files, alreadyOnPost);
    if (problem) throw new Error(problem);
    const paths: string[] = [];
    try {
    for (const file of files) {
      if (viewerRef.current !== current) throw new Error('Your account changed. Please open the post again.');
      const small = await compressStoryImage(file);
      const type = POST_PHOTO_TYPES[small.blob.type] ? small.blob.type : file.type;
      const extension = POST_PHOTO_TYPES[type]; if (!extension) throw new Error('Choose JPG, PNG or WebP photos.');
      const path = postPhotoPath(current, crypto.randomUUID(), extension);
      const { error: failure } = await managedStorageUpload(POST_PHOTO_BUCKET, path, small.blob, { contentType: type, cacheControl: '0', label: 'Post photo' });
      if (failure) throw new Error('A photo could not be uploaded. Nothing was posted — please try again.');
      paths.push(path);
    }
    if (viewerRef.current !== current) throw new Error('Your account changed. Please open the post again.');
    } catch (failure) {
      if (paths.length) await supabase.storage.from(POST_PHOTO_BUCKET).remove(paths);
      throw failure;
    }
    const result = await publishPhotos({ data: { ...candidateMediaPost.parse(fields), paths } });
    if (!result.ok) throw new Error(result.reason);
  };
  /** One-step replace: the new photo is attached first (when there is room) so the post is never left empty, then the old one goes through the kept-copy removal. */
  const replacePhoto = async (old: { id: string; post_id: string | null }, file: File) => {
    if (!old.post_id) throw new Error('This photo is not part of a post.');
    const others = media.filter(m => m.post_id === old.post_id && m.kind === 'image').length;
    const fields = { id: old.post_id, caption, audience, collectible_id: cardId };
    const room = others < MAX_POST_PHOTOS;
    if (room) await publishFiles([file], fields, others);
    const gone = await removePhoto({ data: { id: old.id } });
    if (!gone.ok) throw new Error(room ? `The new photo was added, but the old one could not be removed. ${gone.reason}` : gone.reason);
    if (!room) await publishFiles([file], fields, others - 1);
  };
  const media = model?.media ?? [];
  const photos = profilePhotos(media, model?.posts ?? []);
  const legacyPhotos = model?.legacyPhotos ?? [];
  const coverMode = personalCoverMode(media);
  const photoSlot = (slot: string) => media.find(m => m.slot === slot);
  const renderMedia = (m: typeof media[number]) => viewer ? <div key={`${viewer}:${m.id}`} className="min-w-0"><PersonalCandidateMedia path={m.object_path} kind={m.kind} viewer={viewer} alt={m.kind === 'video' ? 'Post video' : m.slot === 'avatar' ? 'Profile picture' : 'Profile photograph'} />{m.kind === 'image' && m.post_id && <PhotoHeart source="personal" postId={m.post_id} photoId={m.id} />}</div> : null;
  const postSummary = profilePostSummary(model?.posts ?? [], model?.feedPosts ?? [], model?.communityPosts ?? [], model?.feedPostsUnavailable ?? false);
  const posts = [...(model?.posts ?? [])].sort((a,b) => Number(b.pinned)-Number(a.pinned));
  const lookProps = personalLookProps(model?.look ?? null);
  return <AppShell><div className="personal-profile-theme" data-profile-component="PersonalProfileCandidate">
    {publicLook && identity ? <div><div className="mx-auto max-w-6xl px-4 pt-4"><Button variant="outline" size="sm" onClick={() => setPublicLook(false)}>← Back to my editor</Button></div><PersonalProfileVisitor username={identity.username} /></div> : username && (!viewer || model?.unavailable) ? <PersonalProfileVisitor username={username} /> : !viewer ? <div className="personal-empty"><Lock /><h1>Sign in to your personal profile</h1><Button asChild><Link to="/auth" search={{ returnTo: '/preview/personal-profile-candidate' }}>Sign in</Link></Button></div> : query.isPending ? (ownName && (!username || username === ownName)
      // The owner's name and picture are already known, so they show at once while the rest loads.
      ? <main className="personal-page personal-page--approved" aria-busy="true" data-profile-header-first><section className="personal-masthead"><div className="personal-identity">
          <div className="personal-portrait">{profile?.avatar_url ? <StorageImage src={profile.avatar_url} alt="Profile picture" decoding="async" /> : <span>{ownName.slice(0, 2).toUpperCase()}</span>}</div>
          <div className="personal-name"><h1>{profile?.username}<em>.</em></h1><p>@{ownName}</p></div>
          <div className="mt-6 space-y-3" role="status" aria-label="Loading the rest of your profile"><div className="h-4 w-3/4 animate-pulse rounded bg-muted" /><div className="h-4 w-1/2 animate-pulse rounded bg-muted" /><div className="h-24 animate-pulse rounded-lg bg-muted" /></div>
        </div><div className="h-56 animate-pulse rounded-lg bg-muted" /></section></main>
      : <div className="personal-empty">Opening personal profile…</div>) : query.isError ? <div className="personal-empty" role="alert"><p>{query.error.message}</p><Button onClick={() => query.refetch()}>Retry</Button></div> : model?.unavailable ? <div className="personal-empty"><Lock /><h1>Profile unavailable</h1><p>Visitor access remains locked while privacy safeguards are under review.</p></div> : <main className="personal-page personal-page--approved wallpaper-page" data-personal-layout={look.data?.profile_layout??"classic"} {...lookProps.attrs} style={{["--profile-focal" as string]:`${look.data?.profile_cover_position??50}%`,...lookProps.style,...(model?.wallpaper ? wallpaperCss(model.wallpaper) : {})}}>
      <WallpaperBackdrop design={model?.wallpaper ?? null} ownerId={viewer} scope="personal" />
      {model?.needsSetup && <div role="status" className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-primary/40 py-4 text-sm"><div className="min-w-0"><Sparkles className="mb-2 text-primary" /><p className="font-bold">Set up your personal profile</p><p className="text-muted-foreground">This is you as a collector — your name, photo and bio. Your store stays separate on its own page.</p></div><Button onClick={openIdentity}><Pencil />Set up profile</Button></div>}
      <section className="personal-masthead"><div className="personal-identity">
        <div className="personal-portrait">{photoSlot('avatar') ? renderMedia(photoSlot('avatar') as typeof media[number]) : profile?.avatar_url ? <PersonalPhotoViewer key={profile.avatar_url} src={profile.avatar_url} alt="Profile picture" /> : <span>{identity?.display_name.slice(0,2).toUpperCase() ?? '?'}</span>}<Button variant="outline" size="icon" className="personal-portrait-edit" aria-label="Change profile picture" onClick={() => setDialog('Profile picture')}><Camera /></Button></div>
        <div className="personal-name"><h1>{identity?.display_name ?? 'Your personal profile'}<em>.</em></h1><p>{identity ? `@${identity.username}` : 'Create your social identity'}</p><ProfileBadges userId={viewer} className="mt-2" /></div><p className="personal-bio">{identity?.bio}</p><ProfileSocialLinks links={identity?.social_links} className="mt-2" />{viewer && <div className="personal-stories"><StoryRail userId={viewer} label="Your stories" /><StoryHighlights userId={viewer} /></div>}
        <nav className="personal-shortcuts" aria-label="Your places">
          {profile?.username && <Link to="/seller/$username" params={{ username: profile.username }}><Store />Storefront</Link>}
          <Link to="/store"><BarChart3 />Seller Hub</Link><Link to="/vault"><Gem />Vault</Link><Link to="/trades"><Repeat />Trades</Link><Link to="/live"><Radio />Live Shows</Link>
        </nav>
        {viewer && <ProfileFollowCounts userId={viewer} followers={counts.data?.followers} following={counts.data?.following} />}
        <div className="personal-identity-actions"><Button onClick={openIdentity}><Pencil />Edit profile</Button><Button asChild variant="outline"><Link to="/messages"><MessageCircle />Messages</Link></Button>
          <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" aria-label="Manage profile"><MoreHorizontal />Manage</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem className="min-h-11" onSelect={openIdentity}><Pencil />Edit Profile</DropdownMenuItem>
              {siteOwner && <DropdownMenuItem asChild className="min-h-11"><Link to="/customize" data-testid="customize-site-menu"><Paintbrush />Customize PullBid Live</Link></DropdownMenuItem>}
              <DropdownMenuSeparator />
              <DropdownMenuItem className="min-h-11" asChild><Link to="/profile"><Settings />Settings</Link></DropdownMenuItem>
              <DropdownMenuItem className="min-h-11" disabled={!identity} onSelect={() => setDialog('Share profile')}><Share2 />{tx('Share profile')}</DropdownMenuItem>
              <DropdownMenuItem className="min-h-11" disabled={!identity} onSelect={() => setPublicLook(true)}><Eye />View as Visitor</DropdownMenuItem>
            </DropdownMenuContent></DropdownMenu>
          <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="Account settings" data-testid="profile-settings-gear" className="min-h-11 min-w-11"><Settings /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuItem className="min-h-11" asChild><Link to="/settings" search={{ section: 'account' }}><UserRound />Account</Link></DropdownMenuItem>
              <DropdownMenuItem className="min-h-11" asChild><Link to="/settings" search={{ section: 'privacy' }}><ShieldCheck />Privacy and security</Link></DropdownMenuItem>
              <DropdownMenuItem className="min-h-11" asChild><Link to="/settings" search={{ section: 'notifications' }}><Bell />Notifications</Link></DropdownMenuItem>
              <DropdownMenuItem className="min-h-11" asChild><Link to="/settings" search={{ section: 'interests' }}><SlidersHorizontal />Preferences</Link></DropdownMenuItem>
              <DropdownMenuItem className="min-h-11" asChild><Link to="/settings" search={{ section: 'accessibility' }}><Palette />Appearance and accessibility</Link></DropdownMenuItem>
              <DropdownMenuItem className="min-h-11" asChild><Link to="/settings" search={{ section: 'sessions' }}><MonitorSmartphone />Devices and account management</Link></DropdownMenuItem>
              <DropdownMenuItem className="min-h-11" asChild><Link to="/settings"><Settings />All settings</Link></DropdownMenuItem>
              {siteOwner && <><DropdownMenuSeparator /><DropdownMenuItem className="min-h-11" asChild><Link to="/admin"><Crown />Owner Portal</Link></DropdownMenuItem><DropdownMenuItem asChild className="min-h-11"><Link to="/customize"><Paintbrush />Customize PullBid Live</Link></DropdownMenuItem></>}
            </DropdownMenuContent></DropdownMenu></div>
      </div><div className="personal-cover" data-cover-mode={coverMode}>{coverMode==='empty'?<div className="personal-cover-fallback"><span>YOUR COLLECTOR JOURNAL</span><strong>Space for your next chapter.</strong></div>:PERSONAL_COVER_SLOTS.filter(slot=>coverMode==='collage'||photoSlot(slot)).map(slot => { const m = photoSlot(slot); return <div key={slot} className="personal-candidate-panel">{m ? renderMedia(m) : <div className="personal-empty"><Gem /></div>}</div>; })}{coverMode!=='empty'&&<div className="personal-cover-caption"><span>COLLECTOR JOURNAL / 01</span><h2>Stories worth keeping.</h2></div>}<Button variant="outline" size="icon" aria-label="Change cover photo" onClick={() => setDialog('Cover photo')}><Camera /></Button></div></section>
      {viewer && <div className="personal-metrics" aria-label="Profile statistics">
        <MetricCard icon={FileText} label="Posts" value={postSummary.count} />
        <MetricCard icon={ImagePlus} label="Photos" value={photos.length} tone="highlight" />
        <MetricCard icon={Video} label="Videos" value={media.filter(m => m.kind === 'video').length} tone="highlight" />
        <MetricCard icon={Gem} label="Collectibles showcased" value={(model?.posts ?? []).filter(p => p.collectible_id).length} />
      </div>}
      {viewer && <ProfileOwnerAnalytics ownerId={viewer} postDates={(model?.posts ?? []).map(p => p.created_at)} />}
      <ProfileSections value={tab} onChange={setTab} />
      <div className="personal-body"><section className="personal-timeline"><div className="personal-section-tools"><h2>{tx(profileSectionLabel(tab))}</h2>{tab === 'Videos' ? <Button asChild><Link to="/reels/new"><Video />{tx('Add Reel')}</Link></Button> : tab === 'Vault' ? <Button asChild variant="outline"><Link to="/vault"><Gem />{tx('Manage Vault')}</Link></Button> : tab === 'Stories' ? <Button asChild variant="outline"><Link to="/stories/archive">{tx('Private archive')}</Link></Button> : tab !== 'About' && <Button onClick={() => openPost()}>{tab === 'Photos' ? <ImagePlus /> : <Pencil />}{tab === 'Photos' ? 'Add photo' : 'Create post'}</Button>}</div>
        {tab === 'Posts' && <><div className="personal-composer"><Button variant="ghost" className="personal-prompt" onClick={() => openPost()}>What would you like to post?</Button><Button variant="ghost" size="icon" aria-label="Add photos" onClick={() => openPost()}><ImagePlus /></Button><Button variant="ghost" size="icon" aria-label="Add video" onClick={() => openPost()}><Video /></Button><Button variant="ghost" size="icon" aria-label="Share collectible" onClick={() => openPost()}><Gem /></Button></div><div className="personal-section-heading"><h2>Latest posts</h2><div className="flex items-center gap-2"><span>{postSummary.count === null ? 'Posts unavailable' : `${postSummary.count} ${postSummary.count === 1 ? 'post' : 'posts'}`}</span><Button variant="ghost" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>Refresh posts</Button></div></div>{viewer && <ProfileReposts userId={viewer} />}<div className="personal-post-grid">{posts.map((p) => <article id={`post-${p.id}`} key={p.id} className={`personal-post ${media.some(m => m.post_id === p.id) ? 'photo-story' : 'note-story'} ${p.collectible_id ? 'collectible-story' : ''}`}>
          <div className="personal-post-head"><ProfilePostHeader userId={viewer} username={identity?.username ?? ''} iso={p.created_at} audience={LABELS[p.audience as Audience]} pinned={p.pinned} controls={<><Button variant="ghost" size="icon" aria-label="Pin post" title={p.pinned ? 'Unpin post' : 'Pin post'} aria-pressed={p.pinned} disabled={busy} onClick={() => run(() => control({ data: { id: p.id, action: 'pin', value: !p.pinned } }))}><Pin /></Button><Button variant="ghost" size="icon" aria-label="Edit post" title="Edit post" onClick={() => openPost(p.id)}><Pencil /></Button><Button variant="ghost" size="icon" aria-label="Delete post" title="Delete post" onClick={() => { setEditId(p.id); setDialog('Delete post'); }}><Trash2 /></Button></>} /></div>{p.caption && <p className="personal-story-caption">{p.caption}</p>}
          {p.collectible_id && <div className="personal-collectible-heading"><span className="personal-eyebrow">COLLECTOR SPOTLIGHT</span><h3>{model?.cards.find(c => c.id === p.collectible_id)?.name ?? 'Collectible unavailable'}</h3><p>Private collection reference · no Vault photo exposed</p></div>}
          <div className="personal-post-media" data-media-count={media.filter(m => m.post_id === p.id).length}>{media.filter(m => m.post_id === p.id).map(renderMedia)}</div>
          <SocialEngagement source="personal" postId={p.id} allowComments={p.allow_comments} />
        </article>)}{postSummary.empty && <div className="personal-empty"><Sparkles /><h3>Your next chapter starts here.</h3><p>No posts yet. A favorite find, a small moment, something worth keeping.</p><Button onClick={() => openPost()}><Pencil />Create post</Button></div>}</div>{model?.feedPostsUnavailable && <div role="alert" className="my-4 border-l-2 border-destructive pl-3"><p>Your community feed posts could not load.</p><Button variant="outline" onClick={() => void query.refetch()}>Retry feed posts</Button></div>}<FeedProfilePosts posts={model?.feedPosts ?? []} username={identity?.username ?? ''} userId={viewer} onChanged={refresh} /><CommunityProfilePosts posts={model?.communityPosts ?? []} username={identity?.username ?? ''} userId={viewer} /></>}
        {(tab === 'Photos' && !(photos.length + legacyPhotos.length + (!photoSlot('avatar') && profile?.avatar_url ? 1 : 0)) || tab === 'Collectibles' && !posts.some(p => p.collectible_id) || tab === 'Activity' && !posts.length) && <div className="personal-empty"><Gem /><h3>{tab === 'Photos' ? 'A gallery waiting for moments.' : tab === 'Collectibles' ? 'A place for your favorite finds.' : 'Your journal begins with a story.'}</h3><p>{tab === 'Collectibles' ? 'No collectible references shared yet. Private Vault images stay private.' : 'Nothing shared here yet.'}</p><Button variant="outline" onClick={() => openPost()}><Pencil />Create post</Button></div>}
        {tab === 'Stories' && viewer && <StoryHighlights userId={viewer} grid />}
        {tab === 'Vault' && (identity?.username ?? profile?.username) && <ProfileVault username={(identity?.username ?? profile?.username) as string} viewerId={viewer ?? null} />}
        {tab === 'About' && <section className="personal-about"><div className="personal-about-heading"><h2>The person behind the pulls.</h2><Button variant="outline" onClick={openAbout}><Pencil />Edit About</Button></div><p>{identity?.bio || 'No biography added yet.'}</p>{viewer && <ProfileAboutExtras userId={viewer} username={identity?.username ?? profile?.username ?? ''} hasStore={profile?.is_seller === true} joined={(profile as { created_at?: string | null } | null)?.created_at ?? null} ownerInterests={profile?.interests ?? []} />}</section>}
        {tab === 'Videos' && viewer && <ProfileVideos mine header={false} userId={viewer} username={identity?.username ?? profile?.username ?? ''} viewer={viewer} labels={LABELS} videos={media.filter(m => m.slot === 'post' && m.kind === 'video').flatMap(m => { if (!m.post_id) return []; const p = posts.find(p => p.id === m.post_id); return [{ mediaId: m.id, postId: m.post_id, caption: p?.caption ?? '', createdAt: p?.created_at ?? '', allowComments: p?.allow_comments !== false, audience: p?.audience, rating: reelRatingFromPath(m.object_path) }]; })} onEdit={id => openPost(id)} onDelete={id => { setEditId(id); setDialog('Delete post'); }} />}
        {tab === 'Photos' && <><div className="personal-about-heading"><h2>Life through a lens.</h2></div>{owner && viewer && <MemberMediaHistory userId={viewer} />}<div className="personal-gallery personal-photo-gallery">{tab === 'Photos' && !photoSlot('avatar') && profile?.avatar_url && <article><PersonalPhotoViewer key={profile.avatar_url} src={profile.avatar_url} alt="Profile picture" /><div className="personal-photo-controls"><ProfilePhotoOwnerActions avatar onEdit={() => setDialog('Profile picture')} /></div></article>}{(tab === 'Photos' ? photos : media.filter(m => m.slot === 'post' && m.kind === 'video')).map(m => <article key={m.id}>{renderMedia(m)}<div className="personal-photo-controls"><ProfilePhotoOwnerActions avatar={m.slot === 'avatar'} onEdit={() => m.slot === 'avatar' ? setDialog('Profile picture') : openPost(m.post_id ?? undefined)} />{m.post_id && <p>{posts.find(p => p.id === m.post_id)?.caption}</p>}{m.kind === 'image' && m.slot === 'post' && <Select value={m.photo_visibility} disabled={busy || !m.privacy_ready} onValueChange={v => void run(async () => { const saved = await savePhotoPrivacy({data:{id:m.id,photo_visibility:v as 'inherit'|'public'|'only_me'}}); if(viewerRef.current===viewer && saved.photo_visibility===v) setNotice('Photo privacy saved and read back.'); })}><SelectTrigger aria-label="Photo privacy"><SelectValue /></SelectTrigger><SelectContent className="personal-profile-theme z-[250]"><SelectItem value="inherit">Follow post privacy</SelectItem><SelectItem value="public">Public</SelectItem><SelectItem value="only_me">Private</SelectItem></SelectContent></Select>}{m.kind === 'image' && m.slot === 'post' && <p>{m.privacy_ready ? (m.photo_visibility==='only_me'?'Only you can view this photo.':'Profile and post privacy still apply.') : PHOTO_PRIVACY_SETUP}</p>}</div></article>)}</div>{tab === 'Photos' && legacyPhotos.length>0 && <><h3 className="mt-8">Your feed photographs.</h3><FeedProfilePosts posts={(model?.feedPosts ?? []).filter(p => !!p.image_url && !isFeedVideoUrl(p.image_url))} username={identity?.username ?? ''} onChanged={refresh} layout="photos" /></>}{tab === 'Photos' && model?.legacyPhotosUnavailable && <p role="alert">Your feed photographs could not be loaded. Please refresh.</p>}</>}
        {tab === 'Collectibles' && <><h2>Showcase.</h2><div className="personal-gallery">{posts.filter(p => p.collectible_id).map(p => <article key={p.id}><Gem /><h3>{model?.cards.find(c => c.id === p.collectible_id)?.name ?? 'Collectible unavailable'}</h3><p>{p.caption}</p></article>)}</div></>}
        {tab === 'Activity' && identity && <div className="mb-3 flex flex-wrap items-center gap-2 text-sm"><span className="text-muted-foreground">Who can see my activity:</span><Select value={(identity as { activity_audience?: string }).activity_audience ?? 'public'} onValueChange={v => run(() => saveActivityAudience({ data: { activity_audience: v as Audience } }))}><SelectTrigger className="h-9 w-44" aria-label="Who can see my activity"><SelectValue /></SelectTrigger><SelectContent>{(['public','followers','friends','only_me'] as const).map(a => <SelectItem key={a} value={a}>{LABELS[a]}</SelectItem>)}</SelectContent></Select></div>}
        {tab === 'Activity' && <><h2>Recent chapters.</h2>{posts.map(p => <p key={p.id} className="personal-activity">Shared a post · <PostTime iso={p.created_at} /></p>)}</>}
      </section><aside className="personal-aside"><span className="personal-eyebrow">ABOUT</span><h3>The collector.</h3><p>{identity?.bio || "No biography added yet."}</p>{media.some(m => m.slot === "post" && m.kind === "image") && <><h3>Photographs.</h3><div className="personal-sidebar-photos">{media.filter(m => m.slot === "post" && m.kind === "image").slice(0, 3).map(renderMedia)}</div></>}{posts.some(p => p.collectible_id) && <><h3>Showcase.</h3>{posts.filter(p => p.collectible_id).slice(0, 3).map(p => <p key={p.id}>{model?.cards.find(c => c.id === p.collectible_id)?.name ?? "Collectible unavailable"}</p>)}</>}<span className="personal-eyebrow">ACCOUNT</span><div className="personal-separate-links"><Button variant="outline" asChild><Link to="/profile"><Settings />Account & security</Link></Button></div></aside></div>
    </main>}
    {notice && <p role="status" className="p-4 text-primary">{notice}</p>}
    {error && !dialog && <p role="alert" className="p-4 text-destructive">{error}</p>}
    <Dialog open={!!dialog && owner} onOpenChange={v => { if (!v) setDialog(null); }}><DialogContent ref={dialogRef} data-personal-dialog className={`personal-profile-theme personal-dialog ${editorSection ? 'profile-editor-dialog studio-dialog' : ''}`}><DialogTitle>{dialog === 'Share profile' ? tx('Share profile') : editorSection ? 'Edit Profile' : dialog}</DialogTitle><DialogDescription>{dialog === 'Share profile' ? `@${identity?.username ?? ''}` : dialog === 'Profile picture' ? 'Upload or take a picture, then drag and zoom to frame it.' : dialog === 'Cover photo' ? 'Upload a cover, then drag and zoom to frame it.' : 'Only you can see and change this. Visitor access stays locked.'}</DialogDescription>
      {editorSection && <nav className="profile-editor-nav" aria-label="Edit Profile sections">{EDITOR_SECTIONS.map(([key, label, Icon]) => <button key={key} type="button" aria-current={dialog === key ? 'page' : undefined} onClick={() => { if (key === 'Edit profile') openIdentity(); else setDialog(key); if (key === 'Personal Design Studio') setStudioOpened(true); }}><Icon aria-hidden="true" />{label}</button>)}</nav>}
      {dialog === 'Share profile' && identity && <ProfileSharePanel username={identity.username} owner />}
      {(dialog==='Personal Design Studio'||(studioOpened&&!!editorSection))&&viewer&&identity&&<div hidden={dialog!=='Personal Design Studio'}><PersonalDesignStudio key={viewer} ownerId={viewer} name={identity.display_name} username={identity.username} identity={candidateIdentity.parse({username:identity.username,display_name:identity.display_name,bio:identity.bio,audience:identity.audience})} media={media} wallpaper={model?.wallpaper ?? null} refresh={refresh} close={()=>setDialog(null)} /></div>}
      {(dialog === 'Edit profile' || dialog === 'Edit About') && <form noValidate onSubmit={e => { e.preventDefault(); const problem = identityProblem(fields) ?? (dialog === 'Edit profile' ? personalLinksProblem(links) : null); const parsed = candidateIdentity.safeParse(fields); if (problem || !parsed.success) { setError(problem ?? 'Check your details and try again.'); return; } void run(async () => { await saveIdentity({ data: parsed.data }); if (dialog === 'Edit profile') await saveLinks({ data: { links: fieldsToLinks(links) } }); setNotice('Profile identity saved and read back.'); toast.success('Profile saved'); setDialog(null); }); }}>{dialog !== 'Edit About' && <><label>Display name<Input required value={fields.display_name} onChange={e => setFields({...fields,display_name:e.target.value})} /></label><label>Username<Input required value={fields.username} onChange={e => setFields({...fields,username:e.target.value.toLowerCase()})} /></label></>}<label>Bio<Textarea autoFocus={dialog==='Edit About'} aria-label="Bio" value={fields.bio} onChange={e => setFields({...fields,bio:e.target.value})} /></label>{dialog === 'Edit profile' && <fieldset className="space-y-2 rounded-xl border border-border p-3" data-testid="profile-links-editor"><legend className="px-1 text-sm font-semibold">Social links</legend><p className="text-xs text-muted-foreground">Optional. Paste the link to your page on each network. They show on your personal profile to people who can see it.</p>{SOCIAL_PLATFORMS.map(p => <label key={p}>{SOCIAL_LABEL[p]}<Input inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={300} placeholder={`Your ${SOCIAL_LABEL[p]} link`} value={links[p]} onChange={e => setLinks({ ...links, [p]: e.target.value })} /></label>)}</fieldset>}<label>Public profile location<Input aria-label="Public profile location" disabled placeholder="Setup needed — not saved" /></label><p className="text-xs text-muted-foreground">Public location requires a separately reviewed social field. Your private address is never used.</p><label>Profile audience<select className="w-full border bg-background p-2" value={fields.audience} onChange={e => setFields({ ...fields, audience: e.target.value as Audience })}>{Object.entries(LABELS).map(([v,l]) => <option key={v} value={v}>{l}</option>)}</select></label><p className="text-xs text-muted-foreground">Visitor access remains unavailable while privacy safeguards are reviewed.</p><div className="personal-dialog-footer">{error && <p role="alert" className="text-destructive">{error}</p>}<Button type="button" variant="outline" onClick={()=>setDialog(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy?'Saving…':dialog==='Edit About'?'Save About':'Save profile'}</Button></div></form>}
      {dialog === 'Post' && <form onSubmit={e => { e.preventDefault(); void run(async () => { const told = await submitPost(); setNotice(typeof told === 'string' ? told : editId ? 'Post changes saved.' : 'Post published.'); setFiles([]); setGifId(null); gifPostId.current = null; setVideo(null); setDialog(null); }); }}><label>Your post (optional with a photo, GIF or video)<Textarea aria-label="Your post" value={caption} onChange={e => setCaption(e.target.value)} /></label><label>Who can see this<Select value={audience} onValueChange={v => setAudience(v as Audience)}><SelectTrigger aria-label="Post audience"><SelectValue /></SelectTrigger><SelectContent className="personal-profile-theme z-[250]">{Object.entries(LABELS).map(([v,l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent></Select></label><label>Collectible reference<select className="w-full border bg-background p-2" value={cardId ?? ''} onChange={e => setCardId(e.target.value || null)}><option value="">None</option>{model?.cards.map(c => <option key={c.id} value={c.id}>{c.name} · {c.visibility}</option>)}</select></label><label>Photos (optional, up to {MAX_POST_PHOTOS})<Input key={`post-photos-${files.length}`} aria-label="Add photos to your post" type="file" multiple disabled={busy} accept="image/jpeg,image/png,image/webp" onChange={e => { setFiles(Array.from(e.target.files ?? [])); setGifId(null); setVideo(null); setError(''); }} /></label>{!editId && <><label>Video (optional)<Input key={`post-video-${video ? 1 : 0}`} aria-label="Add a video to your post" type="file" disabled={busy} accept={FEED_VIDEO_ACCEPT} onChange={e => { const chosen = e.target.files?.[0] ?? null; const problem = chosen ? feedVideoFileProblem(chosen) : null; setError(problem ?? ''); setVideo(problem ? null : chosen); if (chosen && !problem) { setFiles([]); setGifId(null); } }} /></label><div className="flex items-center gap-2"><GifPicker disabled={busy} onSend={id => { setGifId(id); gifPostId.current = null; setFiles([]); setVideo(null); }} /><span className="text-sm">Add a GIF</span></div>{gifId && <div className="relative w-fit"><GifMessage content={gifMessage(gifId)} /><Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => { setGifId(null); gifPostId.current = null; }}>Remove GIF</Button></div>}{video && <p role="status">{video.name} ready to post. <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => setVideo(null)}>Remove video</Button></p>}{(gifId || video) && <p className="personal-upload-status" role="status">GIF and video posts appear in Community and on your profile for everyone; the audience choice above applies to photo and text posts.</p>}</>}<p className="personal-upload-status" role="status">Each photo is checked before your post appears. Short vertical videos can also be posted as Reels on the Videos tab.</p>{editId && media.filter(m => m.post_id === editId).map(m => <div key={m.id}>{renderMedia(m)}{m.kind === 'image' && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void run(async () => { const gone = await removePhoto({ data: { id: m.id } }); if (!gone.ok) throw new Error(gone.reason); setNotice('Photo removed from this post.'); })}><Trash2 />Remove this photo</Button>}{m.kind === 'image' && <label className="personal-upload-status">Replace this photo<Input key={`replace-${m.id}`} aria-label="Replace this photo" type="file" disabled={busy} accept="image/jpeg,image/png,image/webp" onChange={e => { const chosen = e.target.files?.[0]; if (chosen) void run(async () => { await replacePhoto(m, chosen); setNotice('Photo replaced.'); }); }} /></label>}</div>)}{editId && media.some(m => m.post_id === editId && m.kind === 'image') && <p className="personal-upload-status">A replaced or removed photo leaves the post right away; the new photo is checked before it appears.</p>}<PersonalPhotoPreviews files={files} disabled={busy} onRemove={index => setFiles(current => current.filter((_, i) => i !== index))} />{files.length>0 && <p role="status">{busy ? `Uploading and checking ${files.length} photo${files.length===1?'':'s'}… keep this window open.` : `${files.length} photo${files.length===1?'':'s'} ready to post.`}</p>}<div className="personal-dialog-footer">{error && <p role="alert" className="text-destructive">{error}</p>}<Button type="button" variant="outline" onClick={()=>setDialog(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy || (!caption.trim() && !files.length && !gifId && !video && !(editId && media.some(m => m.post_id === editId)))}>{busy?(files.length?'Posting…':'Saving…'):editId ? 'Save changes' : 'Create post'}</Button></div></form>}
      {(dialog === 'Profile picture' || dialog === 'Cover photo') && viewer && <PersonalImageEditor key={dialog} mode={dialog === 'Profile picture' ? 'avatar' : 'cover'} ownerId={viewer} media={media} avatarUrl={profile?.avatar_url ?? null} layout={(['classic','centered','compact'].includes(look.data?.profile_layout ?? '') ? look.data?.profile_layout : 'classic') as 'classic'|'centered'|'compact'} coverPosition={look.data?.profile_cover_position ?? 50} refresh={refresh} close={() => setDialog(null)} />}
      {dialog === 'Delete post' && <Button variant="destructive" disabled={busy} onClick={() => run(async () => { if (editId) { if (media.some(m => m.post_id === editId && m.slot === 'post' && m.kind === 'video')) { const gone = await removeReel({ data: { post_id: editId } }); if (!gone.ok) throw new Error(gone.reason); window.dispatchEvent(new Event('pb:reels-changed')); } else await control({ data: { id:editId,action:'delete' } }); } setDialog(null); })}>Confirm deletion</Button>}
      {dialog === 'Conversation' && editId && <><SocialEngagement source="personal" postId={editId} allowComments={model?.posts.find(p => p.id === editId)?.allow_comments ?? false} defaultOpen /><Button variant="outline" disabled={busy} onClick={() => run(() => control({ data: { id:editId,action:'comments',value:!model?.posts.find(p => p.id === editId)?.allow_comments } }))}>{model?.posts.find(p => p.id === editId)?.allow_comments ? 'Disable comments' : 'Enable comments'}</Button></>}
      {dialog?.startsWith('Edit comment:') && editId && <><Textarea aria-label="Edit comment text" value={comment} onChange={e => setComment(e.target.value)} /><Button disabled={busy || !comment.trim()} onClick={() => run(async () => { await commentAction({ data: { post_id:editId,id:dialog.split(':')[1],content:comment } }); setDialog('Conversation'); })}>Save comment</Button></>}
      {error && !['Edit profile', 'Edit About', 'Post'].includes(dialog ?? '') && <p role="alert" className="text-destructive">{error}</p>}
    </DialogContent></Dialog>
  </div></AppShell>;
}