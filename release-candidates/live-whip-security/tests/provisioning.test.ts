import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { privateWhipStorageReady } from '../../../supabase/functions/create-stream-input/storage-contract';
import { invokeProvisionedInput, privateCredentialRow, publicPlaybackFields } from '../../../src/lib/liveProvisioning';
const { verifyUser } = vi.hoisted(() => ({ verifyUser: vi.fn() }));
vi.mock('../../../supabase/functions/_shared/auth.ts', () => ({ verifyUser }));
beforeEach(() => { verifyUser.mockResolvedValue({ ok: true, userId: 'fixture-owner' }); });
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
async function fixtureHandler(schemaReady: boolean) {
  let handler: ((request: Request) => Promise<Response>) | undefined;
  const transport = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('https://database.invalid/rest/v1/')) return new Response('[]', { status: schemaReady ? 200 : 400 });
    if (url.startsWith('https://api.cloudflare.com/') && init?.method === 'POST') return Response.json({ success: true, result: { uid: 'a'.repeat(32), rtmps: { url: 'rtmps://fixture.invalid/live/', streamKey: 'fixture-only' }, webRTC: { url: 'https://fixture.invalid/private/webRTC/publish' } } });
    throw new Error('Unexpected fixture transport');
  });
  vi.stubGlobal('fetch', transport);
  vi.stubGlobal('Deno', { env: { get: (key: string) => ({ SUPABASE_URL: 'https://database.invalid', SUPABASE_SERVICE_ROLE_KEY: 'fixture-key', CLOUDFLARE_ACCOUNT_ID: 'fixture-account', CLOUDFLARE_STREAM_API_TOKEN: 'fixture-provider' } as Record<string, string>)[key] }, serve: (callback: typeof handler) => { handler = callback; } });
  await import('../../../supabase/functions/create-stream-input/index');
  if (!handler) throw new Error('fixture handler unavailable');
  return { handler, transport };
}
describe('mocked provisioning endpoint; no network/database/provider calls', () => {
  it('rejects unsigned callers before schema or provider calls', async () => {
    verifyUser.mockResolvedValue({ ok: false, error: 'Unauthorized', status: 401 });
    const { handler, transport } = await fixtureHandler(true);
    const response = await handler(new Request('https://app.invalid', { method: 'POST', body: '{}' }));
    expect(response.status).toBe(401);
    expect(transport).not.toHaveBeenCalled();
  });
  it('blocks provisioning before provider POST when private WHIP column is absent', async () => {
    const { handler, transport } = await fixtureHandler(false);
    const response = await handler(new Request('https://app.invalid', { method: 'POST', body: '{}' }));
    const payload = await response.json();
    expect(response.status).toBe(503);
    expect(payload.setup_code).toBe('PRIVATE_WHIP_STORAGE_REQUIRED');
    expect(transport.mock.calls.every(([url]) => !url.includes('api.cloudflare.com'))).toBe(true);
    expect(Object.keys(payload).includes('whip_url')).toBe(false);
  });
  it('returns only explicit credentials to the authenticated creator, never cached', async () => {
    const { handler, transport } = await fixtureHandler(true);
    const response = await handler(new Request('https://app.invalid', { method: 'POST', body: '{}' }));
    const payload = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(Object.keys(payload).sort()).toEqual(['hls_url', 'live_input_id', 'rtmps_url', 'stream_key', 'whip_url']);
    expect(transport.mock.calls.length).toBe(3);
    expect(transport.mock.calls.slice(0, 2).every(([url]) => url.endsWith('limit=0'))).toBe(true);
  });
  it('fails closed on preflight exceptions without reading any response body', async () => {
    const request = vi.fn(async () => { throw new Error('fixture failure'); });
    expect(await privateWhipStorageReady(request)).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('routes a mocked newly provisioned browser/Flex input only into private storage', async () => {
    const { handler } = await fixtureHandler(true);
    const input = await invokeProvisionedInput(async () => {
      const response = await handler(new Request('https://app.invalid', { method: 'POST', body: '{}' }));
      return { data: await response.json() };
    }, 'fixture room');
    const writes: { table: string; row: Record<string, unknown> }[] = [];
    const save = async (table: string, row: Record<string, unknown>) => { writes.push({ table, row }); };
    await save('live_streams', { id: 'fixture-room', seller_id: 'fixture-owner', ...publicPlaybackFields(input) });
    await save('live_stream_credentials', privateCredentialRow('fixture-room', input));
    expect(writes.length).toBe(2);
    expect(writes.filter(w => w.table === 'live_streams').every(w => !Object.keys(w.row).some(key => ['cf_whip_url', 'cf_stream_key', 'cf_rtmps_url'].includes(key)))).toBe(true);
    expect(writes.filter(w => w.table === 'live_stream_credentials').every(w => w.row.cf_whip_url === input.whip_url)).toBe(true);
    expect(writes[0]?.row.cf_playback_hls === input.hls_url).toBe(true);
  });
});
