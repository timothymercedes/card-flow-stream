import { describe, expect, it } from 'vitest';
import { GROUP_SEARCH_PAGE, groupSearchPattern, searchGroupMessages } from './groupMessageSearch';
import type { GroupDb } from './groupChat';

function database(data: unknown, error: unknown = null) {
  const calls: [string, ...unknown[]][] = [];
  const q = new Proxy({}, { get: (_, key) => key === 'then' ? (resolve: (v: unknown) => unknown) => Promise.resolve({ data, error }).then(resolve) : (...args: unknown[]) => { calls.push([String(key), ...args]); return q; } });
  return { db: { from: (table: string) => { calls.push(['from', table]); return q; } } as unknown as GroupDb, calls };
}
describe('private group message search', () => {
  it('treats percent, underscore and backslash literally', () => expect(groupSearchPattern('  50%_\\  ')).toBe('%50\\%\\_\\\\%'));
  it('never reads for an empty query', async () => {
    const { db, calls } = database([]);
    expect(await searchGroupMessages(db, 'group', '  ')).toEqual({ status: 'ok', value: { rows: [], next: null } });
    expect(calls).toEqual([]);
  });
  it('scopes to the group and excludes removed and system content', async () => {
    const { db, calls } = database([]);
    await searchGroupMessages(db, 'my-group', 'hello');
    expect(calls).toContainEqual(['eq', 'group_id', 'my-group']);
    expect(calls).toContainEqual(['is', 'deleted_at', null]);
    expect(calls).toContainEqual(['neq', 'kind', 'system']);
    expect(calls).toContainEqual(['ilike', 'content', '%hello%']);
  });
  it('returns a further page instead of incorrectly reporting the end', async () => {
    const rows = Array.from({ length: GROUP_SEARCH_PAGE + 1 }, (_, i) => ({ id: String(i) }));
    const { db } = database(rows);
    const result = await searchGroupMessages(db, 'g', 'hello', 40);
    expect(result).toEqual({ status: 'ok', value: { rows: rows.slice(0, 40), next: 80 } });
  });
  it('does not turn refused reads into empty results', async () => {
    const { db } = database(null, { code: '42501', message: 'Access refused' });
    expect((await searchGroupMessages(db, 'g', 'hello')).status).toBe('error');
  });
});