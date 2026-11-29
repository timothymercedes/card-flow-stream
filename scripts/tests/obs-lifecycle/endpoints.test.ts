import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
const { verifyUser } = vi.hoisted(() => ({ verifyUser: vi.fn() }));
vi.mock('../../../supabase/functions/_shared/auth.ts', () => ({ verifyUser }));
const inputId = 'a'.repeat(32), sentinel = 'fixture-private-material';
beforeEach(() => { verifyUser.mockResolvedValue({ ok: true, userId: 'owner' }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetModules(); });
async function fixture(options: { owner?: boolean; providerStatus?: number; result?: unknown; providerSuccess?: boolean; removeDuringProbe?: boolean; throws?: boolean; malformed?: boolean } = {}, endpoint = 'status') {
  let handler: ((request: Request) => Promise<Response>) | undefined, owns = options.owner !== false;
  const transport = vi.fn(async (url: string) => {
    if (url.startsWith('https://database.invalid/rest/v1/obs_profiles')) return Response.json(owns ? [{ user_id: 'owner' }] : []);
    if (url.startsWith('https://database.invalid/rest/v1/live_stream_credentials')) return Response.json([]);
    if (url.startsWith('https://api.cloudflare.com/')) {
      if (options.throws) throw new Error(sentinel);
      if (options.removeDuringProbe) owns = false;
      if (options.malformed) return new Response(sentinel);
      return Response.json({ success: options.providerSuccess ?? true, result: options.result ?? { uid: inputId, enabled: true, status: { current: { state: 'connected', isInput: true } }, video: { fps: sentinel }, streamKey: sentinel } }, { status: options.providerStatus ?? 200 });
    }
    throw new Error('Unexpected fixture transport');
  });
  vi.stubGlobal('fetch', transport);
  vi.stubGlobal('Deno', { env: { get: (key: string) => ({ SUPABASE_URL: 'https://database.invalid', SUPABASE_SERVICE_ROLE_KEY: 'fixture-key', CLOUDFLARE_ACCOUNT_ID: 'fixture-account', CLOUDFLARE_STREAM_API_TOKEN: 'fixture-token' } as Record<string, string>)[key] }, serve: (callback: typeof handler) => { handler = callback; } });
  if (endpoint === 'status') await import('../../../supabase/functions/obs-status/index');
  else await import('../../../supabase/functions/create-stream-input/index');
  if (!handler) throw new Error('fixture handler unavailable');
  const request = (body: unknown = { live_input_id: inputId }) => handler?.(new Request('https://app.invalid', { method: 'POST', body: JSON.stringify(body) }));
  return { request, transport };
}
describe('mocked OBS endpoint lifecycle; no database/provider network', () => {
  it('denies unsigned callers before ownership/provider calls', async () => {
    verifyUser.mockResolvedValue({ ok: false, status: 401, error: 'Unauthorized' });
    const { request, transport } = await fixture(); const response = await request();
    expect(response?.status).toBe(401); expect(transport).not.toHaveBeenCalled();
  });
  it('denies an unrelated owner before the provider call', async () => {
    const { request, transport } = await fixture({ owner: false }); const response = await request();
    expect(response?.status).toBe(404); expect(transport.mock.calls.every(([url]) => !url.includes('api.cloudflare.com'))).toBe(true);
  });
  it('returns connected only for the expected authenticated input, without raw provider material', async () => {
    const { request } = await fixture(); const response = await request(); const payload = await response?.json();
    expect(payload.status).toBe('connected'); expect(payload.isInput).toBe(true); expect(payload.inputId === inputId).toBe(true);
    expect(JSON.stringify(payload).includes(sentinel)).toBe(false); expect(response?.headers.get('cache-control')).toBe('no-store');
  });
  it.each([429, 500, 503])('fails closed on provider HTTP %i with bounded retry', async providerStatus => {
    const { request } = await fixture({ providerStatus }); const payload = await (await request())?.json();
    expect(payload.status).toBe('provider_unavailable'); expect(payload.isInput).toBe(false); expect(payload.retryAfterMs <= 30_000).toBe(true);
  });
  it.each([{ uid: 'wrong', enabled: true, status: { current: { state: 'connected', isInput: true } } }, { uid: inputId, enabled: false, status: { current: { state: 'connected', isInput: true } } }, { uid: inputId, enabled: true, status: { current: { state: 'connected' } } }])('never confirms a wrong/disabled/non-ingesting input', async result => {
    const { request } = await fixture({ result }); const payload = await (await request())?.json();
    expect(payload.isInput).toBe(false); expect(payload.status === 'connected').toBe(false);
  });
  it('requires explicit provider success', async () => {
    const { request } = await fixture({ providerSuccess: false }); expect((await (await request())?.json()).isInput).toBe(false);
  });
  it('rechecks ownership after the provider request', async () => {
    const { request } = await fixture({ removeDuringProbe: true }); expect((await request())?.status).toBe(404);
  });
  it.each([{ throws: true }, { malformed: true }])('sanitizes provider exceptions/malformed bodies', async options => {
    const { request } = await fixture(options); const payload = await (await request())?.json();
    expect(JSON.stringify(payload).includes(sentinel)).toBe(false); expect(payload.isInput === true).toBe(false);
  });
  it('bounds authentication wait without probing a provider', async () => {
    verifyUser.mockImplementation(() => new Promise(() => {}));
    const { request, transport } = await fixture();
    vi.useFakeTimers(); const pending = request();
    await vi.advanceTimersByTimeAsync(8000); expect((await pending)?.status).toBe(503); expect(transport).not.toHaveBeenCalled();
  });
});
describe('unsupported rotation has no side effects', () => {
  it.each([{ rotate: true }, { rotate_input_id: inputId }, { replace_input_id: inputId }])('rejects rotation/replacement before any lookup or provider call', async body => {
    const { request, transport } = await fixture({}, 'create'); const response = await request(body); const payload = await response?.json();
    expect(response?.status).toBe(409); expect(payload.setup_code).toBe('OBS_ROTATION_UNAVAILABLE'); expect(transport).not.toHaveBeenCalled();
  });
  it('rejects disguised unsupported operations instead of creating a second input', async () => {
    const { request, transport } = await fixture({}, 'create'); expect((await request({ action: 'rotate' }))?.status).toBe(400); expect(transport).not.toHaveBeenCalled();
  });
});
