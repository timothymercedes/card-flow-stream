import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { decodePrivateFlexResource, privateFlexPlaybackUrl } from './privateFlexPlayback';

const db = vi.hoisted(() => ({ grant: null as any, participant: { id: 'membership' } as any, acceptedSource: true, deactivated: false }));
vi.mock('@/integrations/supabase/client.server', () => ({
  supabaseAdmin: { rpc: async () => ({ data: false, error: null }), from: (table: string) => {
    const query: any = {
      select: () => query, eq: () => query, limit: () => query,
      maybeSingle: async () => ({ data: table === 'private_flex_playback_grants' ? db.grant : table === 'live_streams' ? privateStream : table === 'account_deactivations' ? (db.deactivated ? { user_id: 'member' } : null) : db.participant, error: null }),
      then: (resolve: (result: any) => void) => resolve({ data: db.acceptedSource ? [{ id: 'accepted-source' }] : [], error: null }),
    };
    return query;
  } },
}));

const streamId = '11111111-1111-4111-8111-111111111111';
const grantId = '33333333-3333-4333-8333-333333333333';
const subject = 'a'.repeat(32);
const manifest = `https://customer-fixture.cloudflarestream.com/${subject}/manifest/video.m3u8`;
const privateStream = { id: streamId, seller_id: 'host', is_private: true, mode: 'show_off', stream_type: 'show_off', status: 'live', is_active: true, cf_playback_hls: manifest };
let encodedJwk = '';

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign']);
  encodedJwk = btoa(JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey)));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

function configure() {
  process.env.CLOUDFLARE_STREAM_SIGNING_KEY_ID = 'fixture-key';
  process.env.CLOUDFLARE_STREAM_SIGNING_JWK = encodedJwk;
  db.grant = { id: grantId, stream_id: streamId, user_id: 'member', expires_at: new Date(Date.now() + 60_000).toISOString() };
  db.participant = { id: 'membership' };
  db.acceptedSource = true;
  db.deactivated = false;
}
async function get(url: string) {
  const mod: any = await import('@/routes/api/private-flex-playback');
  return mod.Route.options.server.handlers.GET({ request: new Request(url) });
}

describe('server-mediated private Flex playback', () => {
  it('rewrites master playlists and media requests without exposing provider tokens', async () => {
    configure();
    const upstreamCalls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      upstreamCalls.push(url);
      return new Response('#EXTM3U\nstream_1080/video.m3u8\n', { status: 200, headers: { 'Content-Type': 'application/vnd.apple.mpegurl' } });
    }));
    const initial = `https://app.test${privateFlexPlaybackUrl(manifest, grantId)}`;
    const response = await get(initial);
    expect(response.status).toBe(200);
    const playlist = await response.text();
    expect(playlist).toContain('/api/private-flex-playback?grant=');
    expect(playlist).not.toContain('cloudflarestream.com');
    expect(upstreamCalls[0]).toContain('cloudflarestream.com');
    expect(upstreamCalls[0]).not.toContain(`/${subject}/`);

    const mediaLine = playlist.split('\n').find((line: string) => line.startsWith('/api/'))!;
    const mediaUrl = new URL(mediaLine, 'https://app.test');
    const logical = decodePrivateFlexResource(mediaUrl.searchParams.get('u')!, manifest);
    expect(logical.hostname).toBe('customer-fixture.cloudflarestream.com');
    expect(logical.pathname).toContain(`/${subject}/manifest/stream_1080/video.m3u8`);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('denies the next request immediately after collaborator withdrawal without calling the provider', async () => {
    configure();
    db.participant = null;
    db.acceptedSource = false;
    const provider = vi.fn();
    vi.stubGlobal('fetch', provider);
    const response = await get(`https://app.test${privateFlexPlaybackUrl(manifest, grantId)}`);
    expect(response.status).toBe(403);
    expect(provider).not.toHaveBeenCalled();
  });

  it('denies an already-issued playback link immediately after account deactivation', async () => {
    configure();
    db.deactivated = true;
    const provider = vi.fn();
    vi.stubGlobal('fetch', provider);
    const response = await get(`https://app.test${privateFlexPlaybackUrl(manifest, grantId)}`);
    expect(response.status).toBe(403);
    expect(provider).not.toHaveBeenCalled();
  });

  it('denies expired grants and foreign provider resources', async () => {
    configure();
    const provider = vi.fn();
    vi.stubGlobal('fetch', provider);
    db.grant.expires_at = new Date(Date.now() - 1000).toISOString();
    expect((await get(`https://app.test${privateFlexPlaybackUrl(manifest, grantId)}`)).status).toBe(403);

    db.grant.expires_at = new Date(Date.now() + 60_000).toISOString();
    const foreign = Buffer.from(`https://evil.example/${subject}/manifest/video.m3u8`).toString('base64url');
    expect((await get(`https://app.test/api/private-flex-playback?grant=${grantId}&u=${foreign}`)).status).toBe(400);
    expect(provider).not.toHaveBeenCalled();
  });

  it('streams non-manifest bytes with private caching only after fresh authorization', async () => {
    configure();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'Content-Type': 'video/mp2t', 'Content-Length': '3' } })));
    const segment = new URL(`/${subject}/manifest/stream_1080/segment-1.ts`, manifest);
    const { encodePrivateFlexResource } = await import('./privateFlexPlayback');
    const response = await get(`https://app.test/api/private-flex-playback?grant=${grantId}&u=${encodePrivateFlexResource(segment, manifest)}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('video/mp2t');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });
});
