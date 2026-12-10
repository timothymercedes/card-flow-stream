import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { POST_PHOTO_BUCKET, personalPhotoPostInput } from './personalPostPhoto';
import { publishPhotoPost, type PhotoPostPorts, type PhotoPostResult } from './personalPostPhoto.server';
import { retryFeedModeration } from './feedModeration';
import { bytesToBase64 } from './storyPublish';

/** Creates or edits the caller's own profile post with photos, after every photo passes the image check. */
export const publishPersonalPhotoPost = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => personalPhotoPostInput.parse(input))
  .handler(async ({ data, context }): Promise<PhotoPostResult> => {
    const { supabase, userId } = context;
    // Unattached uploads are readable by nobody, the owner included, so the bytes are read with the
    // service client; every path was first confirmed to sit in the caller's own folder.
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const bucket = supabaseAdmin.storage.from(POST_PHOTO_BUCKET);
    const ports: PhotoPostPorts = {
      async download(path) { const { data: blob, error } = await bucket.download(path); return error || !blob ? null : new Uint8Array(await blob.arrayBuffer()); },
      async discard(paths) { await bucket.remove(paths); },
      check: (mime, bytes) => retryFeedModeration(async () => {
        const res = await supabase.functions.invoke('moderate-image', { body: { image_url: `data:${mime};base64,${bytesToBase64(bytes)}` } });
        return res.error ? null : res.data;
      }),
      async attached(paths) { const r = await supabaseAdmin.from('personal_social_media').select('id').in('object_path', paths).limit(1); if (r.error) throw new Error('Upload not found'); return r.data.length > 0; },
      async photosOn(postId) {
        const post = await supabase.from('personal_social_posts').select('id').eq('id', postId).eq('user_id', userId).maybeSingle();
        if (post.error || !post.data) return null;
        const held = await supabase.from('personal_social_media').select('id', { count: 'exact', head: true }).eq('post_id', postId).eq('user_id', userId).eq('kind', 'image');
        return held.error ? null : held.count ?? 0;
      },
      // The post and its photos are written with the member's own session, so the ownership rules still decide.
      async savePost(fields, id) {
        const saved = id
          ? await supabase.from('personal_social_posts').update(fields).eq('id', id).eq('user_id', userId).select('id').single()
          : await supabase.from('personal_social_posts').insert({ ...fields, user_id: userId }).select('id').single();
        if (saved.error || !saved.data) throw new Error("Your post couldn't be saved. Please try again.");
        return saved.data.id;
      },
      async attach(postId, paths) {
        const r = await supabase.from('personal_social_media').insert(paths.map(object_path => ({ user_id: userId, post_id: postId, slot: 'post', kind: 'image', object_path }))).select('id');
        return !r.error && r.data?.length === paths.length;
      },
      async detach(postId, paths) {
        const r = await supabase.from('personal_social_media').delete().eq('post_id', postId).eq('user_id', userId).in('object_path', paths);
        return !r.error;
      },
      async removePost(id) { await supabase.from('personal_social_posts').delete().eq('id', id).eq('user_id', userId); },
    };
    return publishPhotoPost(ports, userId, data);
  });
