import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { canAuthorizePrivateFlexPlayback, cloudflareManifestSubject, PRIVATE_FLEX_REFRESH_AFTER_SECONDS, PRIVATE_FLEX_TOKEN_TTL_SECONDS, signCloudflarePlaybackToken, signedCloudflareManifestUrl } from './privateFlexPlayback';

export async function issuePrivateFlexPlayback({ data, context, signing }: {
  data: { streamId: string };
  context: { supabase: any; userId: string };
  signing: { keyId: string; encodedJwk: string } | null;
}) {
    const { supabase, userId } = context;
    if (!userId) throw new Error('Sign in to watch this private Flex.');
    const { data: stream, error } = await supabase.from('live_streams')
      .select('id,seller_id,is_private,mode,stream_type,status,is_active,cf_playback_hls')
      .eq('id', data.streamId).maybeSingle();
    if (error) throw new Error('Private playback authorization is temporarily unavailable.');
    if (!stream) throw new Error('This private Flex is unavailable.');

    let acceptedParticipant = false;
    if (stream.seller_id !== userId) {
      const [participant, invite, request] = await Promise.all([
        supabase.from('stream_collab_participants').select('id').eq('stream_id', data.streamId).eq('user_id', userId).maybeSingle(),
        supabase.from('stream_collab_invites').select('id').eq('stream_id', data.streamId).eq('host_id', stream.seller_id).eq('invitee_id', userId).eq('status', 'accepted').limit(1),
        supabase.from('stream_collab_join_requests').select('id').eq('stream_id', data.streamId).eq('host_id', stream.seller_id).eq('requester_id', userId).eq('status', 'accepted').limit(1),
      ]);
      if (participant.error || invite.error || request.error) throw new Error('Private playback authorization is temporarily unavailable.');
      acceptedParticipant = !!participant.data && ((invite.data?.length ?? 0) > 0 || (request.data?.length ?? 0) > 0);
    }
    if (!canAuthorizePrivateFlexPlayback({
      userId,
      hostId: stream.seller_id,
      acceptedParticipant,
      isPrivate: stream.is_private === true,
      mode: stream.mode ?? '',
      streamType: stream.stream_type ?? '',
      status: stream.status ?? '',
      isActive: stream.is_active === true,
    })) throw new Error('Private playback is available only to the host and accepted participants.');
    if (!stream.cf_playback_hls) throw new Error('Private playback is not ready yet.');

    if (!signing) throw new Error('Private Flex playback needs Cloudflare Stream signing setup before it can be enabled.');

    const subject = cloudflareManifestSubject(stream.cf_playback_hls);
    const { token, expiresAtSeconds } = await signCloudflarePlaybackToken({
      subject,
      keyId: signing.keyId,
      encodedJwk: signing.encodedJwk,
      nowSeconds: Math.floor(Date.now() / 1000),
      ttlSeconds: PRIVATE_FLEX_TOKEN_TTL_SECONDS,
    });
    return {
      playbackUrl: signedCloudflareManifestUrl(stream.cf_playback_hls, token),
      expiresAtSeconds,
      refreshAfterSeconds: PRIVATE_FLEX_REFRESH_AFTER_SECONDS,
    };
}

export const authorizePrivateFlexPlayback = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ streamId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const keyId = process.env['CLOUDFLARE_STREAM_SIGNING_KEY_ID']?.trim();
    const encodedJwk = process.env['CLOUDFLARE_STREAM_SIGNING_JWK']?.trim();
    return issuePrivateFlexPlayback({ data, context, signing: keyId && encodedJwk ? { keyId, encodedJwk } : null });
  });
