import { createFileRoute } from '@tanstack/react-router';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { requirePrivateFlexPlaybackAccess } from '@/lib/privateFlexAccess.server';
import {
  cloudflareManifestSubject,
  decodePrivateFlexResource,
  PRIVATE_FLEX_TOKEN_TTL_SECONDS,
  privateFlexUpstreamUrl,
  rewritePrivateFlexManifest,
  signCloudflarePlaybackToken,
} from '@/lib/privateFlexPlayback';

const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' };
const denied = (status = 403) => new Response(JSON.stringify({ error: 'Private playback is no longer authorized.' }), { status, headers: JSON_HEADERS });

export const Route = createFileRoute('/api/private-flex-playback')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const grantId = url.searchParams.get('grant') ?? '';
        const encodedResource = url.searchParams.get('u') ?? '';
        if (!/^[0-9a-f-]{36}$/i.test(grantId) || !encodedResource) return denied(400);

        const { data: grant, error: grantError } = await supabaseAdmin.from('private_flex_playback_grants' as any)
          .select('id,stream_id,user_id,expires_at').eq('id', grantId).maybeSingle();
        const playbackGrant = grant as { id: string; stream_id: string; user_id: string; expires_at: string } | null;
        if (grantError || !playbackGrant || Date.parse(playbackGrant.expires_at) <= Date.now()) return denied();

        let stream;
        try {
          // This fresh check is the revocation boundary. A deleted participant row or
          // withdrawn accepted invitation/request denies the very next media request.
          stream = await requirePrivateFlexPlaybackAccess({ supabase: supabaseAdmin, userId: playbackGrant.user_id, streamId: playbackGrant.stream_id });
        } catch { return denied(); }

        let logicalResource: URL;
        try { logicalResource = decodePrivateFlexResource(encodedResource, stream.cf_playback_hls!); }
        catch { return denied(400); }

        const keyId = process.env['CLOUDFLARE_STREAM_SIGNING_KEY_ID']?.trim();
        const encodedJwk = process.env['CLOUDFLARE_STREAM_SIGNING_JWK']?.trim();
        if (!keyId || !encodedJwk) return denied(503);

        try {
          const subject = cloudflareManifestSubject(stream.cf_playback_hls!);
          const { token } = await signCloudflarePlaybackToken({
            subject,
            keyId,
            encodedJwk,
            nowSeconds: Math.floor(Date.now() / 1000),
            ttlSeconds: PRIVATE_FLEX_TOKEN_TTL_SECONDS,
          });
          const range = request.headers.get('range');
          const upstream = await fetch(privateFlexUpstreamUrl(logicalResource, token), {
            headers: range ? { Range: range } : undefined,
            redirect: 'manual',
            cache: 'no-store',
          });
          if (upstream.status >= 300 && upstream.status < 400) return denied(502);
          if (!upstream.ok) return denied(upstream.status === 404 ? 404 : 502);

          const contentType = upstream.headers.get('content-type') ?? '';
          const isManifest = logicalResource.pathname.toLowerCase().endsWith('.m3u8') || /mpegurl|m3u8/i.test(contentType);
          if (isManifest) {
            const rewritten = rewritePrivateFlexManifest(await upstream.text(), logicalResource, stream.cf_playback_hls!, grantId);
            return new Response(rewritten, {
              status: 200,
              headers: { 'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8', 'Cache-Control': 'private, no-store' },
            });
          }

          const headers = new Headers({ 'Cache-Control': 'private, no-store' });
          for (const name of ['content-type', 'content-length', 'accept-ranges', 'content-range', 'etag', 'last-modified']) {
            const value = upstream.headers.get(name);
            if (value) headers.set(name, value);
          }
          return new Response(upstream.body, { status: upstream.status, headers });
        } catch {
          return denied(502);
        }
      },
    },
  },
});
