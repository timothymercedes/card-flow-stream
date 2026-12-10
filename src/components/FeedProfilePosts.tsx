import { ProfilePostHeader } from "./ProfilePostHeader";
import { ActivityCard, MerchandiseGroupCard, VaultGroupCard } from "./CompactAnnouncement";
import { groupProfileActivity } from "@/lib/communityActivity";
import { FeedCaption } from './FeedCaption';
import { SocialEngagement, PhotoHeart } from "./SocialEngagement";
import { FeedVideoItem } from './FeedPhotoItem';
import { isFeedVideoUrl } from '@/lib/feedVideo';
import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { saveOwnPost } from '@/lib/postEdit.functions';
import { Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { PersonalPhotoViewer } from './PersonalPhotoViewer';

type FeedPost = { id: string; image_url: string | null; caption: string | null; created_at: string; visibility: string; allow_comments: boolean; activity_kind?: string | null; activity_source_id?: string | null; activity_href?: string | null };
const AUDIENCES: Record<string, string> = { public: 'Public', followers: 'Followers only', friends: 'Close friends', only_me: 'Only me' };

/** Community-feed posts on the owner's profile. Edits/deletes keep a prior-version record in post_edits for staff review. */
export function FeedProfilePosts({ posts, username, onChanged, layout = 'posts', owner = true, userId }: { posts: FeedPost[]; username: string; /** The member whose profile this is, for their picture. */ userId?: string | null; onChanged: () => Promise<void> | void; layout?: 'posts' | 'photos'; owner?: boolean }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [audience, setAudience] = useState('public');
  const [busy, setBusy] = useState(false);
  const saveOwn = useServerFn(saveOwnPost);
  if (!posts.length) return null;

  const save = async (p: FeedPost) => {
    if (!text.trim() && !p.image_url) return toast.error('Write something first.');
    setBusy(true);
    try {
      await saveOwn({ data: { source: 'feed', id: p.id, caption: text, audience: audience as 'public' | 'followers' | 'friends' | 'only_me' } });
      toast.success('Post updated');
      setEditing(null);
      await onChanged();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save.'); } finally { setBusy(false); }
  };

  const remove = async (p: FeedPost) => {
    if (!confirm('Delete this post?')) return;
    setBusy(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error('Sign in again to delete.');
      const audit = await supabase.from('post_edits').insert({ post_id: p.id, user_id: auth.user.id, prev_caption: p.caption, prev_image_url: p.image_url, action: 'delete' });
      if (audit.error) throw audit.error;
      const { error } = await (supabase.rpc as unknown as (fn: string, args: object) => Promise<{ error: { message: string } | null }>)('soft_delete_post', { _post_id: p.id });
      if (error) throw new Error(error.message);
      toast.success('Post deleted');
      await onChanged();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not delete.'); } finally { setBusy(false); }
  };

  const audienceOf = (p: FeedPost) => AUDIENCES[p.visibility] ?? 'Only me';
  const controls = (p: FeedPost) => owner && editing !== p.id ? <>
    <Button variant="ghost" size="icon" aria-label={layout === 'photos' ? 'Edit photo caption' : 'Edit feed post'} title="Edit caption and audience" disabled={busy} onClick={() => { setEditing(p.id); setText(p.caption ?? ''); setAudience(p.visibility in AUDIENCES ? p.visibility : 'public'); }}><Pencil /></Button>
    <Button variant="ghost" size="icon" aria-label={layout === 'photos' ? 'Delete photo post' : 'Delete feed post'} title="Delete post" disabled={busy} onClick={() => void remove(p)}><Trash2 /></Button>
  </> : null;
  const editor = (p: FeedPost) => (
    <div className="mt-3 space-y-2">
      <Textarea aria-label="Edit post text" value={text} onChange={(e) => setText(e.target.value)} />
      <select aria-label="Who can see this" className="w-full rounded-md border border-border bg-background p-2 text-sm" value={audience} onChange={(e) => setAudience(e.target.value)}>
        {Object.entries(AUDIENCES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <div className="flex justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={() => setEditing(null)}>Cancel</Button>
        <Button disabled={busy} onClick={() => void save(p)}>{busy ? 'Saving…' : 'Save changes'}</Button>
      </div>
    </div>
  );
  // A member's own photo, video and text posts stay full size; only automatic announcements are compact.
  const full = (p: FeedPost) => (
    <article id={layout === 'posts' ? `post-${p.id}` : undefined} key={p.id} className="profile-post-card">
      {layout === 'photos' && p.image_url && <PersonalPhotoViewer src={p.image_url} alt="Feed photograph" caption={p.caption ?? ''} />}
      <ProfilePostHeader userId={userId} username={username} iso={p.created_at} audience={audienceOf(p)} controls={controls(p)} />
      {editing === p.id ? editor(p) : p.caption ? <div className="mt-3"><FeedCaption text={p.caption} /></div> : null}
      {layout === 'posts' && p.image_url && <div className="profile-post-media">{isFeedVideoUrl(p.image_url) ? <FeedVideoItem src={p.image_url} caption={p.caption ?? ''} /> : <PersonalPhotoViewer src={p.image_url} alt="Feed photograph" caption={p.caption ?? ''} />}</div>}
      {p.image_url && !isFeedVideoUrl(p.image_url) && <PhotoHeart source="feed" postId={p.id} photoId={p.id} />}
      <SocialEngagement source="feed" postId={p.id} allowComments={p.allow_comments} />
    </article>
  );
  const rows = posts.map((p) => ({ ...p, caption: p.caption ?? '', user_id: userId ?? '', username }));
  const original = (id: string) => posts.find((p) => p.id === id)!;
  const items = layout === 'photos' ? rows.map((post) => ({ type: 'post' as const, post })) : groupProfileActivity(rows);

  return (
    <section aria-label={layout === 'photos' ? 'Feed photographs' : 'Feed posts'} className={layout === 'photos' ? 'personal-gallery personal-photo-gallery' : 'profile-post-list'} data-testid="feed-profile-posts">
      {items.map((item) => {
        if (item.type === 'post') {
          const p = original(item.post.id);
          if (layout === 'photos' || !p.activity_kind || editing === p.id) return full(p);
          return <div id={`post-${p.id}`} key={p.id}><ActivityCard post={item.post} audience={audienceOf(p)} controls={controls(p)} /></div>;
        }
        const group = item.group, anchor = original(group.anchor.id), open = group.posts.find((x) => x.id === editing);
        const rowControls = owner ? (x: { id: string }) => <span className="flex shrink-0">{controls(original(x.id))}</span> : undefined;
        return (
          <div id={`post-${anchor.id}`} key={anchor.id} className="space-y-3">
            {open && full(original(open.id))}
            {item.type === 'vault'
              ? <VaultGroupCard group={item.group} audience={audienceOf(anchor)} rowControls={rowControls} />
              : <MerchandiseGroupCard group={item.group} audience={audienceOf(anchor)} rowControls={rowControls} />}
          </div>
        );
      })}
    </section>
  );
}
