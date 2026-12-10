import { PostTime } from "@/components/PageKit";
import { FeedCaption } from './FeedCaption';
import { SocialEngagement, PhotoHeart } from "./SocialEngagement";
import { FeedVideoItem } from './FeedPhotoItem';
import { isFeedVideoUrl } from '@/lib/feedVideo';
import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { saveOwnPost } from '@/lib/postEdit.functions';
import { Pencil, Trash2, Globe2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { PersonalPhotoViewer } from './PersonalPhotoViewer';

type FeedPost = { id: string; image_url: string | null; caption: string | null; created_at: string; visibility: string; allow_comments: boolean };
const AUDIENCES: Record<string, string> = { public: 'Public', followers: 'Followers only', friends: 'Close friends', only_me: 'Only me' };

/** Community-feed posts on the owner's profile. Edits/deletes keep a prior-version record in post_edits for staff review. */
export function FeedProfilePosts({ posts, username, onChanged, layout = 'posts', owner = true }: { posts: FeedPost[]; username: string; onChanged: () => Promise<void> | void; layout?: 'posts' | 'photos'; owner?: boolean }) {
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

  return (
    <section aria-label={layout === 'photos' ? 'Feed photographs' : 'Feed posts'} className={layout === 'photos' ? 'personal-gallery personal-photo-gallery' : 'mt-6 space-y-3'} data-testid="feed-profile-posts">
      {posts.map((p) => (
        <article id={layout === 'posts' ? `post-${p.id}` : undefined} key={p.id} className="rounded-lg border border-border bg-card p-4">
          {layout === 'photos' && p.image_url && <PersonalPhotoViewer src={p.image_url} alt="Feed photograph" caption={p.caption ?? ''} />}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
            <p className="min-w-0 break-words text-xs text-muted-foreground"><span className="font-semibold text-foreground">@{username}</span> · <PostTime iso={p.created_at} /> · <Globe2 className="inline h-3 w-3" /> {AUDIENCES[p.visibility] ?? 'Only me'}</p>
            {owner && editing !== p.id && (
              <div className="flex shrink-0 gap-1">
                <Button variant="ghost" size="icon" aria-label={layout === 'photos' ? 'Edit photo caption' : 'Edit feed post'} title="Edit caption and audience" disabled={busy} onClick={() => { setEditing(p.id); setText(p.caption ?? ''); setAudience(p.visibility in AUDIENCES ? p.visibility : 'public'); }}><Pencil /></Button>
                <Button variant="ghost" size="icon" aria-label={layout === 'photos' ? 'Delete photo post' : 'Delete feed post'} title="Delete post" disabled={busy} onClick={() => void remove(p)}><Trash2 /></Button>
              </div>
            )}
          </div>
          {editing === p.id ? (
            <div className="mt-2 space-y-2">
              <Textarea aria-label="Edit post text" value={text} onChange={(e) => setText(e.target.value)} />
              <select aria-label="Who can see this" className="w-full rounded-md border border-border bg-background p-2 text-sm" value={audience} onChange={(e) => setAudience(e.target.value)}>
                {Object.entries(AUDIENCES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <div className="flex justify-end gap-2">
                <Button variant="outline" disabled={busy} onClick={() => setEditing(null)}>Cancel</Button>
                <Button disabled={busy} onClick={() => void save(p)}>{busy ? 'Saving…' : 'Save changes'}</Button>
              </div>
            </div>
          ) : (
            <FeedCaption text={p.caption ?? ''} />
          )}
          {layout === 'posts' && p.image_url && (isFeedVideoUrl(p.image_url) ? <FeedVideoItem src={p.image_url} caption={p.caption ?? ''} /> : <PersonalPhotoViewer src={p.image_url} alt="Feed photograph" caption={p.caption ?? ''} />)}
          {p.image_url && !isFeedVideoUrl(p.image_url) && <PhotoHeart source="feed" postId={p.id} photoId={p.id} />}
          <SocialEngagement source="feed" postId={p.id} allowComments={p.allow_comments} />
        </article>
      ))}
    </section>
  );
}
