import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { MAX_FEED_PHOTO_BYTES, sniffImageMime } from './feedPhoto';
import { retryFeedModeration } from './feedModeration';
import { bytesToBase64 } from './storyPublish';
import { isShareableBucket, mediaUpdateCaption, type MemberMediaKind } from './memberMediaShare';

/**
 * A member publishes one of their own earlier pictures to Community. Nothing is shared automatically: the member
 * asks for it, the record is read as that member (so it must be theirs), the picture gets the same check as any
 * Community photo, and the same picture is never posted twice. The file itself is never moved or removed.
 */
export const shareMemberMediaUpdate = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: row, error } = await supabase.from('member_media_history').select('id,user_id,kind,bucket,object_path,uploaded_at').eq('id', data.id).maybeSingle();
    if (error || !row || row.user_id !== userId) throw new Error('Picture not found.');
    if (!isShareableBucket(row.bucket)) return { ok: false as const, reason: 'This picture is stored privately and cannot be posted to Community from here.' };
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const bucket = supabaseAdmin.storage.from(row.bucket);
    const url = bucket.getPublicUrl(row.object_path).data.publicUrl;
    const existing = await supabase.from('posts').select('id').eq('user_id', userId).eq('image_url', url).is('deleted_at', null).limit(1);
    if (existing.error) throw new Error('Your posts could not be checked. Please try again.');
    if (existing.data?.[0]) return { ok: true as const, id: existing.data[0].id, status: 'already' as const };

    const { data: blob, error: readError } = await bucket.download(row.object_path);
    if (readError || !blob) throw new Error('The picture could not be read. Please try again.');
    if (blob.size > MAX_FEED_PHOTO_BYTES) return { ok: false as const, reason: 'This picture is too large to post.' };
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const mime = sniffImageMime(bytes);
    if (!mime) return { ok: false as const, reason: 'This file type cannot be posted to Community.' };
    const verdict = await retryFeedModeration(async () => {
      const res = await supabase.functions.invoke('moderate-image', { body: { image_url: `data:${mime};base64,${bytesToBase64(bytes)}` } });
      return res.error ? null : res.data;
    });
    if (verdict.status === 'rejected') return { ok: false as const, reason: verdict.reason };

    const { data: profile } = await supabase.from('profiles').select('username').eq('id', userId).maybeSingle();
    if (!profile?.username) throw new Error('Set up your profile before posting.');
    const post = { user_id: userId, username: profile.username, caption: mediaUpdateCaption(row.kind as MemberMediaKind, row.uploaded_at), image_url: url, allow_comments: true };
    const id = crypto.randomUUID();
    const saved = verdict.status === 'approved'
      ? await supabase.from('posts').insert({ id, ...post })
      : await supabaseAdmin.from('posts').insert({ id, ...post, moderation_status: 'pending' });
    if (saved.error) { console.error('media update post failed', saved.error.code, saved.error.message); throw new Error("Couldn't post this picture. Please try again."); }
    return { ok: true as const, id, status: verdict.status };
  });
