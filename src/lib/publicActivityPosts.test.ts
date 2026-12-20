import { describe, expect, it } from 'vitest';
import { publicActivityRows } from './publicActivityPosts.server';
const rows = [{ id: 'ordinary', activity_kind: null }, { id: 'hidden', activity_kind: 'profile_picture' }, { id: 'current', activity_kind: 'store_logo' }];
const read = (error: unknown = null) => ({ from: () => ({ select: () => ({ in: async () => ({ data: [{ id: 'current' }], error }) }) }) });
describe('public profile activity privacy', () => {
  it('keeps ordinary and currently visible posts but removes hidden, deleted or opted-out updates', async () => {
    expect(await publicActivityRows(rows, read())).toEqual([rows[0], rows[2]]);
  });
  it('fails closed for activity while keeping ordinary posts when the privacy read fails', async () => {
    expect(await publicActivityRows(rows, read(new Error('unavailable')))).toEqual([rows[0]]);
  });
});
