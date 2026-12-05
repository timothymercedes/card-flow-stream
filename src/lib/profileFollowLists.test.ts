import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), range: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: mocks.rpc } }));
import { loadProfileFollowList } from './profileFollowLists';

describe('profile follower list reads', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rpc.mockReturnValue({ range: mocks.range });
    mocks.range.mockResolvedValue({ data: [], error: null });
  });
  it('gets followers from the existing privacy-filtered RPC for the selected profile', async () => {
    const person = { id: 'member-2', username: 'collector', avatar_url: 'photo', seller_status: '' };
    mocks.range.mockResolvedValue({ data: [person], error: null });
    expect(await loadProfileFollowList('member-1', 'followers', 0)).toEqual([person]);
    expect(mocks.rpc).toHaveBeenCalledWith('list_followers', { _user: 'member-1' });
    expect(mocks.range).toHaveBeenCalledWith(0, 49);
  });
  it('gets following separately and reads the next batch', async () => {
    await loadProfileFollowList('member-1', 'following', 50);
    expect(mocks.rpc).toHaveBeenCalledWith('list_following', { _user: 'member-1' });
    expect(mocks.range).toHaveBeenCalledWith(50, 99);
  });
  it('does not invent people when the authorized read returns no rows', async () => {
    expect(await loadProfileFollowList('member-1', 'followers', 0)).toEqual([]);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
  it('reports failed reads instead of presenting an empty list or bypassing privacy', async () => {
    mocks.range.mockResolvedValue({ data: null, error: { message: 'denied' } });
    await expect(loadProfileFollowList('member-1', 'followers', 0)).rejects.toThrow('could not load');
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
});