import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import { issuePrivateFlexPlayback } from './privateFlexPlayback.functions';
import { canAuthorizePrivateFlexPlayback, cloudflareManifestSubject, PRIVATE_FLEX_TOKEN_TTL_SECONDS, signCloudflarePlaybackToken, signedCloudflareManifestUrl, verifyCloudflarePlaybackToken } from './privateFlexPlayback';

const streamId = '11111111-1111-4111-8111-111111111111';
const subject = 'a'.repeat(32);
const manifest = `https://customer-fixture.cloudflarestream.com/${subject}/manifest/video.m3u8`;
const keyId = 'fixture-signing-key';
const nowSeconds = 1_800_000_000;
let privateJwk: JsonWebKey;
let publicJwk: JsonWebKey;
let encodedJwk: string;

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  encodedJwk = btoa(JSON.stringify(privateJwk));
});
afterEach(() => vi.unstubAllEnvs());

function database(stream: Record<string, unknown> | null, participant: { id: string } | null = null, fail = false, acceptedSource = !!participant) {
  return {
    from(table: string) {
      const query = {
        select: () => query,
        eq: () => query,
        limit: () => query,
        maybeSingle: async () => fail ? { data: null, error: { message: 'private database detail' } } : { data: table === 'live_streams' ? stream : participant, error: null },
        then: (resolve: (result: { data: Array<{ id: string }>; error: null }) => void) => resolve({ data: acceptedSource ? [{ id: 'accepted-source' }] : [], error: null }),
      };
      return query;
    },
  };
}
const privateStream = { id: streamId, seller_id: 'host', is_private: true, mode: 'show_off', stream_type: 'show_off', status: 'live', is_active: true, cf_playback_hls: manifest };
const handler = ({ data, context }: { data: { streamId: string }; context: { supabase: any; userId: string } }) => {
  const configuredKeyId = process.env['CLOUDFLARE_STREAM_SIGNING_KEY_ID'];
  const configuredJwk = process.env['CLOUDFLARE_STREAM_SIGNING_JWK'];
  return issuePrivateFlexPlayback({ data, context, signing: configuredKeyId && configuredJwk ? { keyId: configuredKeyId, encodedJwk: configuredJwk } : null });
};
function configureSigning() {
  vi.stubEnv('CLOUDFLARE_STREAM_SIGNING_KEY_ID', keyId);
  vi.stubEnv('CLOUDFLARE_STREAM_SIGNING_JWK', encodedJwk);
}
function tokenFrom(url: string) { const token = new URL(url).pathname.split('/')[1]; if (!token) throw new Error('Token missing'); return token; }

describe('private Flex authenticated playback authorization', () => {
  it('issues a one-minute signed path token to the host without exposing key material', async () => {
    configureSigning();
    const result = await handler({ data: { streamId }, context: { userId: 'host', supabase: database(privateStream) } });
    expect(result.expiresAtSeconds - Math.floor(Date.now() / 1000)).toBe(PRIVATE_FLEX_TOKEN_TTL_SECONDS);
    expect(PRIVATE_FLEX_TOKEN_TTL_SECONDS).toBeLessThanOrEqual(60);
    expect(result.refreshAfterSeconds).toBe(40);
    expect(result.refreshAfterSeconds).toBeLessThan(PRIVATE_FLEX_TOKEN_TTL_SECONDS);
    expect(result.playbackUrl).not.toContain(`/${subject}/`);
    await expect(verifyCloudflarePlaybackToken({ token: tokenFrom(result.playbackUrl), publicJwk, expectedSubject: subject, expectedKeyId: keyId, nowSeconds: Math.floor(Date.now() / 1000) })).resolves.toMatchObject({ sub: subject, kid: keyId });
    expect(result).not.toHaveProperty('encodedJwk');
    expect(result).not.toHaveProperty('keyId');
  });
  it('allows an accepted participant but denies guests, invitees, removed users, unrelated users and admins without membership', async () => {
    configureSigning();
    await expect(handler({ data: { streamId }, context: { userId: 'accepted', supabase: database(privateStream, { id: 'membership' }) } })).resolves.toHaveProperty('playbackUrl');
    for (const userId of ['', 'invited-not-accepted', 'removed-participant', 'unrelated-user', 'admin']) {
      await expect(handler({ data: { streamId }, context: { userId, supabase: database(privateStream) } }), userId).rejects.toThrow();
    }
  });
  it('denies public, ended, inactive and auction streams and does not return their playback URL', async () => {
    configureSigning();
    for (const patch of [{ is_private: false }, { status: 'ended' }, { is_active: false }, { mode: 'auction' }, { stream_type: 'auction' }]) {
      await expect(handler({ data: { streamId }, context: { userId: 'host', supabase: database({ ...privateStream, ...patch }) } })).rejects.toThrow('host and accepted participants');
    }
  });
  it('refuses a new playback token after accepted invitation withdrawal even with stale membership', async () => {
    configureSigning();
    await expect(handler({ data: { streamId }, context: { userId: 'removed', supabase: database(privateStream, { id: 'stale-membership' }, false, false) } })).rejects.toThrow('host and accepted participants');
  });
  it('fails closed with an explicit provider setup blocker when signing is absent', async () => {
    // The machine running the tests may hold real signing settings; this case is about their absence.
    vi.stubEnv('CLOUDFLARE_STREAM_SIGNING_KEY_ID', '');
    vi.stubEnv('CLOUDFLARE_STREAM_SIGNING_JWK', '');
    await expect(handler({ data: { streamId }, context: { userId: 'host', supabase: database(privateStream) } })).rejects.toThrow('signing setup');
  });
  it('does not leak database or signing errors', async () => {
    configureSigning();
    await expect(handler({ data: { streamId }, context: { userId: 'host', supabase: database(privateStream, null, true) } })).rejects.toThrow('temporarily unavailable');
  });
});

describe('Cloudflare signed manifest format and direct local manifest enforcement', () => {
  it('validates provider URLs and replaces the complete subject with the token', async () => {
    const { token } = await signCloudflarePlaybackToken({ subject, keyId, encodedJwk, nowSeconds });
    const signed = signedCloudflareManifestUrl(manifest, token);
    expect(cloudflareManifestSubject(manifest)).toBe(subject);
    expect(new URL(signed).pathname).toBe(`/${token}/manifest/video.m3u8`);
    expect(() => signedCloudflareManifestUrl(`https://evil.example/${subject}/manifest/video.m3u8`, token)).toThrow();
    expect(() => signedCloudflareManifestUrl(`${manifest}?token=unsigned`, token)).toThrow();
  });

  it('denies a direct unsigned manifest, accepts a valid token, and denies expired or tampered tokens', async () => {
    const server: Server = createServer((request, response) => {
      void (async () => {
        const token = request.url?.split('/')[1] ?? '';
        if (!token || token === subject) { response.writeHead(403); response.end('signed URL required'); return; }
        try {
          await verifyCloudflarePlaybackToken({ token, publicJwk, expectedSubject: subject, expectedKeyId: keyId, nowSeconds });
          response.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' }); response.end('#EXTM3U\n# fixture only');
        } catch { response.writeHead(401); response.end('invalid or expired token'); }
      })();
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('fixture server missing port');
      const base = `http://127.0.0.1:${address.port}`;
      const valid = await signCloudflarePlaybackToken({ subject, keyId, encodedJwk, nowSeconds });
      const expired = await signCloudflarePlaybackToken({ subject, keyId, encodedJwk, nowSeconds: nowSeconds - PRIVATE_FLEX_TOKEN_TTL_SECONDS - 30 });
      expect((await fetch(`${base}/${subject}/manifest/video.m3u8`)).status).toBe(403);
      expect((await fetch(`${base}/${valid.token}/manifest/video.m3u8`)).status).toBe(200);
      expect((await fetch(`${base}/${expired.token}/manifest/video.m3u8`)).status).toBe(401);
      expect((await fetch(`${base}/${valid.token.slice(0, -2)}aa/manifest/video.m3u8`)).status).toBe(401);
    } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
  });

  it('requires fresh authorization after removal rather than trusting an earlier membership', () => {
    expect(canAuthorizePrivateFlexPlayback({ userId: 'member', hostId: 'host', acceptedParticipant: true, isPrivate: true, mode: 'show_off', streamType: 'show_off', status: 'live', isActive: true })).toBe(true);
    expect(canAuthorizePrivateFlexPlayback({ userId: 'member', hostId: 'host', acceptedParticipant: false, isPrivate: true, mode: 'show_off', streamType: 'show_off', status: 'live', isActive: true })).toBe(false);
  });
});
