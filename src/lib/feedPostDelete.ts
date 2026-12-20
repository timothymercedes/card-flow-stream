import { supabase } from '@/integrations/supabase/client';

/**
 * The owner deletes one of their own Community posts: the earlier version is recorded for staff review first, then
 * the post is removed for everyone through the owner-only database step. Shared by the profile Posts list and Photos.
 */
export async function deleteOwnFeedPost(post: { id: string; caption: string | null; image_url: string | null }): Promise<void> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error('Sign in again to delete.');
  const audit = await supabase.from('post_edits').insert({ post_id: post.id, user_id: auth.user.id, prev_caption: post.caption, prev_image_url: post.image_url, action: 'delete' });
  if (audit.error) throw audit.error;
  const { error } = await (supabase.rpc as unknown as (fn: string, args: object) => Promise<{ error: { message: string } | null }>)('soft_delete_post', { _post_id: post.id });
  if (error) throw new Error(error.message);
}
