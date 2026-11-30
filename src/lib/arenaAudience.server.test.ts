import { afterEach, describe, expect, it, vi } from 'vitest';
const request = vi.hoisted(() => ({ header: undefined as string | undefined }));
vi.mock('@tanstack/react-start/server', () => ({ getRequestHeader: () => request.header }));
import { arenaRequestViewer } from './arenaAudience.server';
afterEach(() => { request.header = undefined; });
describe('public Arena caller identity', () => {
  it('keeps genuinely anonymous reads public', async () => {
    const getUser = vi.fn(); expect(await arenaRequestViewer({ auth: { getUser } })).toBeUndefined(); expect(getUser).not.toHaveBeenCalled();
  });
  it('rechecks the supplied token before using a signed-in viewer', async () => {
    request.header = 'Bearer fixture-token';
    const getUser = vi.fn(async () => ({ data: { user: { id: 'verified' } }, error: null }));
    expect(await arenaRequestViewer({ auth: { getUser } })).toBe('verified');
    expect(getUser).toHaveBeenCalledWith('fixture-token');
  });
  it('cannot downgrade an invalid supplied token to anonymous visibility', async () => {
    request.header = 'Bearer invalid-fixture';
    await expect(arenaRequestViewer({ auth: { getUser: async () => ({ data: { user: null }, error: 'invalid' }) } })).rejects.toThrow('unavailable');
  });
});