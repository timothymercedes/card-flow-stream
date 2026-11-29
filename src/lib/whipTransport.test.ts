import { describe, it, expect, vi } from 'vitest';
import { exchangeWhipOffer } from './whipTransport';
const publishing = 'https://fixture.invalid/private-fixture/webRTC/publish';
describe('WHIP transport credential-safe failures', () => {
  it('does not read or expose a failed provider response body', async () => {
    const response = new Response(publishing, { status: 503 });
    const text = vi.spyOn(response, 'text');
    const transport = vi.fn(async () => response);
    const error = await exchangeWhipOffer(publishing, 'fixture-offer', transport).catch(value => value);
    expect(error.message.includes(publishing)).toBe(false);
    expect(text).not.toHaveBeenCalled();
  });
  it('does not forward a network exception containing publishing material', async () => {
    const error = await exchangeWhipOffer(publishing, 'fixture-offer', async () => { throw new Error(publishing); }).catch(value => value);
    expect(error.message.includes(publishing)).toBe(false);
  });
  it('rejects an external session cleanup location', async () => {
    await expect(exchangeWhipOffer(publishing, 'fixture-offer', async () => new Response('fixture-answer', { headers: { location: 'https://other.invalid/session' } }))).rejects.toThrow('Could not connect');
  });
  it('rejects a credential-bearing session URL', async () => {
    await expect(exchangeWhipOffer(publishing, 'fixture-offer', async () => new Response('fixture-answer', { headers: { location: 'https://user:fixture@fixture.invalid/session' } }))).rejects.toThrow('Could not connect');
  });
  it('accepts the owner exchange and same-origin relative cleanup without affecting HLS', async () => {
    const transport = vi.fn(async () => new Response('fixture-answer', { headers: { location: '/session/fixture' } }));
    const result = await exchangeWhipOffer(publishing, 'fixture-offer', transport);
    expect(result.answer).toBe('fixture-answer');
    expect(new URL(result.resourceUrl ?? '').origin === new URL(publishing).origin).toBe(true);
    expect(transport.mock.calls.length).toBe(1);
  });
});