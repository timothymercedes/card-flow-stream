import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import { issuePrivateFlexPlayback } from './privateFlexPlayback.functions';
import { canAuthorizePrivateFlexPlayback, cloudflareManifestSubject, PRIVATE_FLEX_GRANT_TTL_SECONDS, PRIVATE_FLEX_REFRESH_AFTER_SECONDS, PRIVATE_FLEX_TOKEN_TTL_SECONDS, signCloudflarePlaybackToken, signedCloudflareManifestUrl, verifyCloudflarePlaybackToken } from './privateFlexPlayback';

const grantDb = vi.hoisted(() => ({ writes: [] as any[], fail: false }));
vi.mock('@/integrations/supabase/client.server', () => ({
  supabaseAdmin: { from: (table: string) => {
    if (table !== 'private_flex_playback_grants') throw new Error(`Unexpected table ${table}`);
    const query = {
      upsert: (row: any) => { grantDb.writes.push(row); return query; },
      select: () => query,
      single: async () => grantDb.fail ? { data: null, error: { message: 'private grant detail' } } : { data: { id: '33333333-3333-4333-8333-333333333333' }, error: null },
    };
    return query;
  } },
}));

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
afterEach(() => { vi.unstubAllEnvs(); grantDb.writes = []; grantDb.fail = false; });

function database(stream: Record<string, unknown> | null, participant: { id: string } | null = null, fail = false, acceptedSource = !!participant, deactivated = false) {
  return {
    // not suspended; the suspension answer was added to the access check after this fake was written
    rpc: async () => ({ data: false, error: fail ? { message: 'unavailable' } : null }),
    from(table: string) {
      const query = {
        select: () => query,
        eq: () => query,
        limit: () => query,
        maybeSingle: async () => fail ? { data: null, error: { message: 'private database detail' } } : { data: table === 'live_streams' ? stream : table === 'account_deactivations' ? (deactivated ? { user_id: 'deactivated-member' } : null) : participant, error: null },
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
  it('issues an opaque grant without exposing the provider URL, token or key material', async () => {
    configureSigning();
    const result = await handler({ data: { streamId }, context: { userId: 'host', supabase: database(privateStream) } });
    const remainingSeconds = result.expiresAtSeconds - Math.floor(Date.now() / 1000);
    expect(remainingSeconds).toBeGreaterThanOrEqual(PRIVATE_FLEX_GRANT_TTL_SECONDS - 1);
    expect(remainingSeconds).toBeLessThanOrEqual(PRIVATE_FLEX_GRANT_TTL_SECONDS);
    expect(result.refreshAfterSeconds).toBe(PRIVATE_FLEX_REFRESH_AFTER_SECONDS);
    expect(result.refreshAfterSeconds).toBeLessThan(PRIVATE_FLEX_GRANT_TTL_SECONDS);
    expect(result.playbackUrl).toMatch(/^\/api\/private-flex-playback\?grant=33333333-3333-4333-8333-333333333333&u=/);
    expect(result.playbackUrl).not.toContain('cloudflarestream.com');
    expect(result.playbackUrl).not.toContain(`/${subject}/`);
    expect(result).not.toHaveProperty('encodedJwk');
    expect(result).not.toHaveProperty('keyId');
    expect(grantDb.writes).toEqual([expect.objectContaining({ stream_id: streamId, user_id: 'host' })]);
  });
  it('allows an accepted participant but denies guests, invitees, removed users, unrelated users and admins without membership', async () => {
    configureSigning();
    await expect(handler({ data: { streamId }, context: { userId: 'accepted', supabase: database(privateStream, { id: 'membership' }) } })).resolves.toHaveProperty('playbackUrl');
    for (const userId of ['', 'invited-not-accepted', 'removed-participant', 'unrelated-user', 'admin']) {
      await expect(handler({ data: { streamId }, context: { userId, supabase: database(privateStream) } }), userId).rejects.toThrow();
    }
    expect(grantDb.writes).toHaveLength(1);
  });
  it('denies public, ended, inactive and auction streams and does not return their playback URL', async () => {
    configureSigning();
    for (const patch of [{ is_private: false }, { status: 'ended' }, { is_active: false }, { mode: 'auction' }, { stream_type: 'auction' }]) {
      await expect(handler({ data: { streamId }, context: { userId: 'host', supabase: database({ ...privateStream, ...patch }) } })).rejects.toThrow('host and accepted participants');
    }
    expect(grantDb.writes).toHaveLength(0);
  });
  it('refuses a new playback grant after accepted invitation withdrawal even with stale membership', async () => {
    configureSigning();
    await expect(handler({ data: { streamId }, context: { userId: 'removed', supabase: database(privateStream, { id: 'stale-membership' }, false, false) } })).rejects.toThrow('host and accepted participants');
    expect(grantDb.writes).toHaveLength(0);
  });
  it('refuses a new playback grant immediately after account deactivation', async () => {
    configureSigning();
    await expect(handler({ data: { streamId }, context: { userId: 'deactivated-member', supabase: database(privateStream, null, false, false, true) } })).rejects.toThrow('no longer authorized');
    expect(grantDb.writes).toHaveLength(0);
  });
  it('fails closed with an explicit provider setup blocker when signing is absent', async () => {
    vi.stubEnv('CLOUDFLARE_STREAM_SIGNING_KEY_ID', '');
    vi.stubEnv('CLOUDFLARE_STREAM_SIGNING_JWK', '');
    await expect(handler({ data: { streamId }, context: { userId: 'host', supabase: database(privateStream) } })).rejects.toThrow('signing setup');
    expect(grantDb.writes).toHaveLength(0);
  });
  it('does not leak database, grant or signing errors', async () => {
    configureSigning();
    await expect(handler({ data: { streamId }, context: { userId: 'host', supabase: database(privateStream, null, true) } })).rejects.toThrow('temporarily unavailable');
    grantDb.fail = true;
    await expect(handler({ data: { streamId }, context: { userId: 'host', supabase: database(privateStream) } })).rejects.toThrow('temporarily unavailable');
    expect(JSON.stringify(grantDb)).not.toContain('private grant detail');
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
      // Change a full signature byte, not the final base64 padding bits (which can decode identically).
      const signatureStart = valid.token.lastIndexOf('.') + 1;
      const tampered = valid.token.slice(0, signatureStart) + (valid.token[signatureStart] === 'A' ? 'B' : 'A') + valid.token.slice(signatureStart + 1);
      expect((await fetch(`${base}/${tampered}/manifest/video.m3u8`)).status).toBe(401);
    } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
  });

  it('requires fresh authorization after removal rather than trusting an earlier membership', () => {
    expect(canAuthorizePrivateFlexPlayback({ userId: 'member', hostId: 'host', acceptedParticipant: true, isPrivate: true, mode: 'show_off', streamType: 'show_off', status: 'live', isActive: true })).toBe(true);
    expect(canAuthorizePrivateFlexPlayback({ userId: 'member', hostId: 'host', acceptedParticipant: false, isPrivate: true, mode: 'show_off', streamType: 'show_off', status: 'live', isActive: true })).toBe(false);
  });
});
