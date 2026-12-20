import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useNavigate } from '@tanstack/react-router';
import { Eye, EyeOff, ImagePlus, Pencil, RefreshCw, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { shareMemberMediaUpdate } from '@/lib/memberMediaShare.functions';
import { deleteAlbumPicture, setAlbumPictureVisibility, syncProfilePictureAlbum } from '@/lib/memberPhotoAlbum.functions';
import { sealedOrigin } from '@/lib/memberPhotoAlbum';
import { historyPublicUrl, isShareableBucket } from '@/lib/memberMediaShare';
import { saveOwnPost } from '@/lib/postEdit.functions';
import { removePersonalPostPhoto } from '@/lib/personalProfileCandidate.functions';
import { savePersonalPhotoPrivacy } from '@/lib/personalPhotoPrivacy.functions';
import { deleteOwnFeedPost } from '@/lib/feedPostDelete';
import { isPersonalPhotoPost, mergeGalleryRecords, photoKey, type PhotoUse } from '@/lib/photoGallery';
import { tx } from '@/lib/phase2Text';
import { PersonalCandidateMedia } from './PersonalCandidateMedia';
import { GalleryImage, ProfilePhotoGallery, type GalleryPhoto, type PhotoAction } from './ProfilePhotoGallery';

const PRIVATE_BUCKET = 'personal-profile-media';
const HISTORY_KINDS = ['profile_picture', 'cover_photo', 'store_logo', 'store_banner'] as const;
type OwnerMedia = { id: string; post_id: string | null; object_path: string; kind: string; slot: string; created_at?: string | null; photo_visibility: string; privacy_ready: boolean };
type OwnerPost = { id: string; caption?: string | null; audience?: string | null; allow_comments?: boolean | null };
type FeedPost = { id: string; image_url: string | null; caption: string | null; created_at: string; visibility: string; allow_comments: boolean; activity_kind?: string | null };

type Audience = 'public' | 'followers' | 'friends' | 'only_me';
const AUDIENCES: Record<Audience, string> = { public: 'Public', followers: 'Followers only', friends: 'Close friends', only_me: 'Only me' };
const DELETE_CONFIRM = { title: 'Delete this picture', text: "Delete this picture? This can't be undone.", action: 'Delete', destructive: true };
const IN_USE_CONFIRM = { title: 'This picture is in use', text: 'This picture is in use now. Change or remove it first, then delete it here.', action: 'Change or remove it' };

/**
 * The owner's own Photos: every personal picture in one gallery with its management menu. It reuses the existing
 * steps for each kind of picture (album hide and delete, post photo privacy and removal, own Community post edit
 * and delete), so the servers and the database stay the only judges of what the owner may do.
 */
export function OwnerPhotoGallery({ userId, username, media, posts, feedPosts, avatarUrl, onChanged, onEditPicture, onEditPost }: {
  userId: string; username: string; media: OwnerMedia[]; posts: OwnerPost[]; feedPosts: FeedPost[]; avatarUrl: string | null;
  onChanged: () => Promise<void> | void; onEditPicture: (which: 'Profile picture' | 'Cover photo') => void; onEditPost: (postId?: string) => void;
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const share = useServerFn(shareMemberMediaUpdate), sync = useServerFn(syncProfilePictureAlbum), removeAlbum = useServerFn(deleteAlbumPicture), changeVisibility = useServerFn(setAlbumPictureVisibility), saveOwn = useServerFn(saveOwnPost);
  const [removePostPhoto, savePhotoPrivacy] = useOwnerPhotoSteps();
  const [editing, setEditing] = useState<FeedPost | null>(null);
  const [text, setText] = useState('');
  const [audience, setAudience] = useState<Audience>('public');
  const [saving, setSaving] = useState(false);
  const key = useMemo(() => ['member-media-history', userId], [userId]);
  const history = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await supabase.from('member_media_history').select('id,kind,bucket,object_path,uploaded_at,is_current,visibility').eq('user_id', userId).in('kind', [...HISTORY_KINDS]).order('uploaded_at', { ascending: false, nullsFirst: false }).order('id').limit(200);
      if (error) throw error;
      const base = import.meta.env.VITE_SUPABASE_URL as string;
      // Each picture's own Community post (made automatically when the picture was saved), if it has one.
      const made = await supabase.from('posts').select('id,activity_source_id').eq('user_id', userId).in('activity_kind', [...HISTORY_KINDS]).is('deleted_at', null).limit(300);
      const postOf = new Map((made.data ?? []).map((p) => [p.activity_source_id, p.id]));
      return Promise.all((data ?? []).map(async (r) => {
        let url: string | null = null;
        if (isShareableBucket(r.bucket)) url = historyPublicUrl(base, r.bucket, r.object_path);
        // A hidden picture was moved out of public storage: only its owner is served it, checked on every request.
        else if (sealedOrigin(userId, r.object_path)) url = `/api/storage-media?bucket=${r.bucket}&path=${encodeURIComponent(r.object_path)}`;
        // An earlier cover photo is kept in private storage: the owner opens it through a short-lived link.
        else if (r.kind === 'cover_photo' && !r.is_current) { const signed = await supabase.storage.from(r.bucket).createSignedUrl(r.object_path, 3600); url = signed.error ? null : signed.data?.signedUrl ?? null; }
        return { ...r, url, post_id: postOf.get(r.id) ?? null };
      }));
    },
    staleTime: 60_000,
  });
  const reload = async () => { await Promise.all([client.invalidateQueries({ queryKey: key }), onChanged()]); };
  // Opening Photos brings the album up to date with the picture in use now (a new picture added, a replaced one kept).
  useEffect(() => {
    let cancelled = false;
    void sync().then((r) => { if (!cancelled && (r.added || r.changed)) void client.invalidateQueries({ queryKey: key }); }).catch(() => {});
    const onChange = () => { void sync().then(() => client.invalidateQueries({ queryKey: key })).catch(() => {}); };
    window.addEventListener('pb:profile-changed', onChange);
    return () => { cancelled = true; window.removeEventListener('pb:profile-changed', onChange); };
  }, [sync, client, key]);

  const photos = useMemo<GalleryPhoto[]>(() => {
    const out: GalleryPhoto[] = [];
    const replace = (use: PhotoUse): PhotoAction => {
      const store = use === 'store_logo' || use === 'store_banner';
      const run = () => { if (store) void navigate({ to: '/store-editor' }); else onEditPicture(use === 'cover_photo' ? 'Cover photo' : 'Profile picture'); };
      return { key: 'replace', label: 'Replace or reset picture', icon: <RefreshCw className="h-4 w-4" />, run };
    };
    const blockedDelete = (use: PhotoUse): PhotoAction => ({ key: 'delete', label: 'Delete picture', icon: <Trash2 className="h-4 w-4" />, destructive: true, confirm: IN_USE_CONFIRM, run: replace(use).run });
    const parents = new Map(posts.map((p) => [p.id, p]));

    // Pictures placed on the profile now, and photos the member added to their own posts.
    for (const m of media) {
      if (m.kind !== 'image') continue;
      const image = (mode: 'thumb' | 'full') => <PersonalCandidateMedia key={`${userId}:${m.id}:${mode}`} path={m.object_path} kind="image" viewer={userId} alt={tx('Photo')}>{(url, failed) => <GalleryImage src={url} alt={tx('Photo')} mode={mode} onError={failed} />}</PersonalCandidateMedia>;
      const slotUse: PhotoUse | null = m.slot === 'avatar' ? 'profile_picture' : /^cover[0-2]$/.test(m.slot) ? 'cover_photo' : null;
      if (slotUse && !m.post_id) { out.push({ key: photoKey({ bucket: PRIVATE_BUCKET, path: m.object_path }), uses: [slotUse], inUse: [slotUse], date: m.created_at ?? null, hidden: false, image, engagement: null, actions: [replace(slotUse), blockedDelete(slotUse)] }); continue; }
      const post = m.post_id ? parents.get(m.post_id) : undefined;
      if (m.slot !== 'post' || !post) continue;
      const hidden = m.photo_visibility === 'only_me' || post.audience === 'only_me';
      const actions: PhotoAction[] = [{ key: 'edit', label: 'Edit caption and audience', icon: <Pencil className="h-4 w-4" />, run: () => onEditPost(post.id) }];
      if (m.privacy_ready) actions.push(m.photo_visibility === 'only_me'
        ? { key: 'show', label: 'Restore hidden picture', icon: <Eye className="h-4 w-4" />, run: async () => { await savePhotoPrivacy({ data: { id: m.id, photo_visibility: 'inherit' } }); toast.success(tx('Shown again. Your post and profile privacy still apply.')); await reload(); } }
        : { key: 'hide', label: 'Hide from public profile', icon: <EyeOff className="h-4 w-4" />, run: async () => { await savePhotoPrivacy({ data: { id: m.id, photo_visibility: 'only_me' } }); toast.success(tx('Hidden. Only you can see it now.')); await reload(); } });
      actions.push({ key: 'delete', label: 'Delete picture', icon: <Trash2 className="h-4 w-4" />, destructive: true, confirm: DELETE_CONFIRM, run: async () => { const gone = await removePostPhoto({ data: { id: m.id } }); if (!gone.ok) throw new Error(gone.reason); toast.success(tx('Picture deleted.')); await reload(); } });
      out.push({ key: photoKey({ bucket: PRIVATE_BUCKET, path: m.object_path }), uses: ['uploaded'], inUse: [], date: m.created_at ?? null, hidden, image, caption: post.caption ?? null, engagement: { source: 'personal', postId: post.id, photoId: m.id, allowComments: post.allow_comments !== false }, actions });
    }
    // The account picture, when it is not one of the profile's own placed pictures.
    if (avatarUrl && !media.some((m) => m.slot === 'avatar' && m.kind === 'image')) out.push({ key: photoKey({ url: avatarUrl }), uses: ['profile_picture'], inUse: ['profile_picture'], date: null, hidden: false, image: (mode) => <GalleryImage src={avatarUrl} alt={tx('Profile picture')} mode={mode} />, engagement: null, actions: [replace('profile_picture'), blockedDelete('profile_picture')] });

    // Picture history: profile pictures, cover photos, store logos and banners, in use or earlier.
    // The profile picture in use is kept twice (on the profile and for the rest of the app): it is one picture here.
    const placedAvatar = media.find((m) => m.slot === 'avatar' && m.kind === 'image' && !m.post_id);
    for (const r of history.data ?? []) {
      const use = r.kind as PhotoUse, url = r.url;
      const samePicture = placedAvatar && r.is_current && r.kind === 'profile_picture' && isShareableBucket(r.bucket);
      const actions: PhotoAction[] = [];
      if (r.is_current) actions.push(replace(use));
      else actions.push(r.visibility === 'public'
        ? { key: 'hide', label: 'Hide from public profile', icon: <EyeOff className="h-4 w-4" />, run: () => setVisibility(r.id, 'private') }
        : { key: 'show', label: 'Restore hidden picture', icon: <Eye className="h-4 w-4" />, run: () => setVisibility(r.id, 'public') });
      if (url && isShareableBucket(r.bucket) && !r.post_id) actions.push({ key: 'share', label: 'Post to Community', icon: <Send className="h-4 w-4" />, run: async () => {
        const done = await share({ data: { id: r.id } });
        if (!done.ok) throw new Error(done.reason);
        toast.success(done.status === 'already' ? tx('This picture is already in Community.') : done.status === 'pending' ? tx('Sent for a quick review before it appears in Community.') : tx('Posted to Community.'));
        void client.invalidateQueries({ queryKey: ['feed'] }); await reload();
      } });
      actions.push(r.is_current ? blockedDelete(use) : { key: 'delete', label: 'Delete picture', icon: <Trash2 className="h-4 w-4" />, destructive: true, confirm: DELETE_CONFIRM, run: async () => {
        const gone = await removeAlbum({ data: { id: r.id } });
        if (!gone.ok) throw new Error(gone.reason);
        toast.success(gone.fileRemoved ? tx('Picture deleted.') : tx('Removed from your Photos. Your Community post still shows it.'));
        await reload();
      } });
      out.push({ key: samePicture ? photoKey({ bucket: PRIVATE_BUCKET, path: placedAvatar.object_path }) : photoKey({ bucket: r.bucket, path: r.object_path }), uses: [use], inUse: r.is_current ? [use] : [], date: r.uploaded_at, hidden: !r.is_current && r.visibility !== 'public',
        image: url ? (mode) => <GalleryImage src={url} alt={tx('Photo')} mode={mode} /> : null,
        engagement: r.post_id && (r.is_current || r.visibility === 'public') ? { source: 'feed', postId: r.post_id, allowComments: true } : null, actions });
    }

    // Photos the member posted to Community themselves. Vault, trade and product announcements are never Photos.
    for (const p of feedPosts) {
      const url = p.image_url;
      if (!url || !isPersonalPhotoPost(p)) continue;
      // Showing a hidden photo again opens the audience choice still set to Only me: the member picks who sees it.
      const edit = (to: Audience) => () => { setText(p.caption ?? ''); setAudience(to); setEditing(p); };
      const now = (p.visibility in AUDIENCES ? p.visibility : 'only_me') as Audience;
      out.push({ key: photoKey({ url }), uses: ['uploaded'], inUse: [], date: p.created_at, hidden: p.visibility === 'only_me', caption: p.caption,
        image: (mode) => <GalleryImage src={url} alt={tx('Photo')} mode={mode} />,
        engagement: { source: 'feed', postId: p.id, photoId: p.id, allowComments: p.allow_comments },
        actions: [
          { key: 'edit', label: 'Edit caption and audience', icon: <Pencil className="h-4 w-4" />, run: edit(now) },
          now === 'only_me' ? { key: 'show', label: 'Restore hidden picture', icon: <Eye className="h-4 w-4" />, run: edit('only_me') } : { key: 'hide', label: 'Hide from public profile', icon: <EyeOff className="h-4 w-4" />, run: async () => { await saveOwn({ data: { source: 'feed', id: p.id, audience: 'only_me' } }); toast.success(tx('Hidden. Only you can see it now.')); await reload(); } },
          { key: 'delete', label: 'Delete picture', icon: <Trash2 className="h-4 w-4" />, destructive: true, confirm: DELETE_CONFIRM, run: async () => { await deleteOwnFeedPost(p); toast.success(tx('Picture deleted.')); await reload(); } },
        ] });
    }
    return mergeGalleryRecords(out);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media, posts, feedPosts, avatarUrl, history.data, userId]);

  async function setVisibility(id: string, visibility: 'public' | 'private') {
    const done = await changeVisibility({ data: { id, visibility } });
    if (!done.ok) throw new Error(tx(done.reason));
    if (visibility === 'public') toast.success(tx('Shown in your Photos for visitors.'));
    else if (done.address === 'in_use') toast.success(tx('Hidden from your Photos. It still shows where you use it elsewhere.'));
    else if (done.address === 'pending') toast.warning(tx('Hidden from your Photos, but its direct address could not be closed yet. Please try again.'));
    else toast.success(tx('Hidden. Only you can see it now.'));
    await reload();
  }

  return <>
    {history.isError && <p role="alert" className="mb-2 text-sm text-destructive">{tx('Some of your pictures could not be loaded. Please refresh.')}</p>}
    <ProfilePhotoGallery photos={photos} username={username} empty={<><h3>{tx('A gallery waiting for moments.')}</h3><p>{tx('Nothing shared here yet.')}</p><Button variant="outline" onClick={() => onEditPost()}><ImagePlus />{tx('Add photo')}</Button></>} />
    <Dialog open={!!editing} onOpenChange={(v) => { if (!v && !saving) setEditing(null); }}>
      {editing && <DialogContent className="personal-profile-theme z-[330]">
        <DialogTitle>{tx('Edit caption and audience')}</DialogTitle>
        <DialogDescription>{tx('The caption shows with this photo in Community and on your profile.')}</DialogDescription>
        <Textarea aria-label={tx('Caption')} value={text} maxLength={5000} onChange={(e) => setText(e.target.value)} />
        <Select value={audience} onValueChange={(v) => setAudience(v as Audience)}>
          <SelectTrigger aria-label={tx('Who can see this')} className="min-h-11"><SelectValue /></SelectTrigger>
          <SelectContent className="personal-profile-theme z-[340]">{(Object.keys(AUDIENCES) as Audience[]).map((a) => <SelectItem key={a} value={a}>{tx(AUDIENCES[a])}</SelectItem>)}</SelectContent>
        </Select>
        <div className="flex justify-end gap-2">
          <Button variant="outline" className="min-h-11" disabled={saving} onClick={() => setEditing(null)}>{tx('Cancel')}</Button>
          <Button className="min-h-11" disabled={saving} onClick={() => { setSaving(true); void saveOwn({ data: { source: 'feed', id: editing.id, caption: text, audience } }).then(async () => { toast.success(tx('Saved.')); setEditing(null); await reload(); }).catch((e: unknown) => toast.error(e instanceof Error ? e.message : tx('That could not be done. Please try again.'))).finally(() => setSaving(false)); }}>{saving ? tx('Working…') : tx('Save')}</Button>
        </div>
      </DialogContent>}
    </Dialog>
  </>;
}

/** The two existing steps for a photo inside one of the member's own profile posts. */
function useOwnerPhotoSteps() {
  return [useServerFn(removePersonalPostPhoto), useServerFn(savePersonalPhotoPrivacy)] as const;
}
