import { describe, expect, it } from 'vitest';
import { runAccountDeletion, USER_SCOPED_TABLES, type AccountDeletionDb } from './accountDeletion.server';

function fake(over: Partial<AccountDeletionDb> = {}) {
  const calls: string[] = [];
  const db: AccountDeletionDb = {
    openShows: async () => { calls.push('openShows'); return { data: [], error: null }; },
    releaseBidder: async () => { calls.push('release'); return { data: { ok: true }, error: null }; },
    deleteAuthUser: async () => { calls.push('deleteUser'); return { error: null }; },
    purge: async (table) => { calls.push(`purge:${table}`); return { error: null }; },
    ...over,
  };
  const wrap = <K extends keyof AccountDeletionDb>(k: K, label: string) => {
    if (!over[k]) return;
    const inner = over[k] as (...a: unknown[]) => unknown;
    (db as any)[k] = (...a: unknown[]) => { calls.push(label); return inner(...a); };
  };
  wrap('openShows', 'openShows'); wrap('releaseBidder', 'release'); wrap('deleteAuthUser', 'deleteUser');
  return { db, calls };
}

describe('account deletion never erases a show or a winning bid', () => {
  it('a seller with a live or paused show is refused and nothing is removed', async () => {
    const { db, calls } = fake({ openShows: async () => ({ data: [{ id: 'show' }], error: null }) });
    const r = await runAccountDeletion(db, 'u');
    expect(r).toMatchObject({ success: false, reason: 'open_show' });
    expect(calls).toEqual(['openShows']);
  });
  it('the high bidder of an unsettled round is refused and nothing is removed', async () => {
    const { db, calls } = fake({ releaseBidder: async () => ({ data: { ok: false }, error: null }) });
    const r = await runAccountDeletion(db, 'u');
    expect(r).toMatchObject({ success: false, reason: 'unsettled_high_bid' });
    expect(calls).toEqual(['openShows', 'release']);
  });
  it('a failed or unreadable check never falls through to deletion', async () => {
    for (const over of [
      { openShows: async () => ({ data: null, error: { code: 'X' } }) },
      { releaseBidder: async () => ({ data: null, error: { code: 'PGRST202' } }) },
      { releaseBidder: async () => ({ data: null, error: null }) },
    ] as Partial<AccountDeletionDb>[]) {
      const { db, calls } = fake(over);
      expect((await runAccountDeletion(db, 'u')).success).toBe(false);
      expect(calls.some((c) => c === 'deleteUser' || c.startsWith('purge:'))).toBe(false);
    }
  });
  it('when the database refuses the deletion (a bid arrived meanwhile) no record is purged', async () => {
    const { db, calls } = fake({ deleteAuthUser: async () => ({ error: { code: 'unexpected_failure' } }) });
    const r = await runAccountDeletion(db, 'u');
    expect(r).toMatchObject({ success: false, reason: 'delete_failed' });
    expect(calls.filter((c) => c.startsWith('purge:'))).toEqual([]);
  });
  it('a clean account is deleted first and its remaining records purged afterwards', async () => {
    const { db, calls } = fake();
    expect(await runAccountDeletion(db, 'u')).toEqual({ success: true });
    expect(calls.slice(0, 3)).toEqual(['openShows', 'release', 'deleteUser']);
    expect(calls.slice(3)).toEqual(USER_SCOPED_TABLES.map((t) => `purge:${t}`));
  });
  it('removes both private activity records after deletion without purging permanent payout protection history', async () => {
    const { db, calls } = fake();
    expect(await runAccountDeletion(db, 'u')).toEqual({ success: true });
    expect(calls).toContain('purge:member_activity_sessions');
    expect(calls).toContain('purge:member_activity_settings');
    expect(calls).not.toContain('purge:seller_payout_restrictions');
    expect(calls).not.toContain('purge:seller_payout_relief_reviews');
  });
  it('a purge problem after deletion does not report failure', async () => {
    const { db } = fake({ purge: async () => ({ error: { code: '42501' } }) });
    expect(await runAccountDeletion(db, 'u')).toEqual({ success: true });
  });
});
