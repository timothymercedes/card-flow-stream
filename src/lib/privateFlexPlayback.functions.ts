import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { cloudflareManifestSubject, PRIVATE_FLEX_GRANT_TTL_SECONDS, PRIVATE_FLEX_REFRESH_AFTER_SECONDS, privateFlexPlaybackUrl } from './privateFlexPlayback';

export async function issuePrivateFlexPlayback({ data, context, signing }: {
  data: { streamId: string };
  context: { supabase: any; userId: string };
  signing: { keyId: string; encodedJwk: string } | null;
}) {
  const { requirePrivateFlexPlaybackAccess } = await import('./privateFlexAccess.server');
  const stream = await requirePrivateFlexPlaybackAccess({ supabase: context.supabase, userId: context.userId, streamId: data.streamId });
  if (!signing) throw new Error('Private Flex playback needs Cloudflare Stream signing setup before it can be enabled.');

  // The browser receives only an opaque grant. The provider signing key and signed
  // Cloudflare URL stay server-side; each playlist/segment request repeats access checks.
  cloudflareManifestSubject(stream.cf_playback_hls!);
  const expiresAtSeconds = Math.floor(Date.now() / 1000) + PRIVATE_FLEX_GRANT_TTL_SECONDS;
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { data: grant, error } = await supabaseAdmin.from('private_flex_playback_grants' as any).upsert({
    stream_id: data.streamId,
    user_id: context.userId,
    expires_at: new Date(expiresAtSeconds * 1000).toISOString(),
  } as any, { onConflict: 'stream_id,user_id' }).select('id').single();
  const grantId = (grant as any)?.id as string | undefined;
  if (error || !grantId) throw new Error('Private playback authorization is temporarily unavailable.');

  return {
    playbackUrl: privateFlexPlaybackUrl(stream.cf_playback_hls!, grantId),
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
