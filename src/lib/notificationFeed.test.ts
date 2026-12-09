import { describe, expect, it } from 'vitest';
import { createNotificationFeed, type NoticeFeedState, type NoticePage } from './notificationFeed';
import type { Notice } from './notificationCenter';

const notice = (id: string): Notice => ({ id, type: 'order', body: id, link: '/orders', read: false, created_at: '2026-12-09T06:35:00Z' });
const empty: NoticeFeedState = { items: [], unreadCount: 0, loading: true, loadingMore: false, error: null, hasMore: false };

describe('account notification feed', () => {
  it('finishes initial loading after a failure and retries actual reads', async () => {
    let state = empty;
    let failed = true;
    const feed = createNotificationFeed(async () => {
      if (failed) throw new Error('offline');
      return { items: [notice('1')], unreadCount: 3, hasMore: false };
    }, 200, next => { state = next; });
    await feed.reload();
    expect(state.loading).toBe(false);
    expect(state.error).not.toBeNull();
    failed = false;
    await feed.reload();
    expect(state.items.map(row => row.id)).toEqual(['1']);
    expect(state.error).toBeNull();
    expect(state.unreadCount).toBe(3);
  });
  it('reads beyond the first 200 notices and preserves older notices on refresh', async () => {
    let state = empty;
    const offsets: number[] = [];
    const feed = createNotificationFeed(async offset => {
      offsets.push(offset);
      return { items: [notice(String(offset))], unreadCount: 205, hasMore: offset === 0 };
    }, 200, next => { state = next; });
    await feed.reload();
    await feed.loadMore();
    expect(state.items.map(row => row.id)).toEqual(['0', '200']);
    expect(state.hasMore).toBe(false);
    await feed.reload();
    expect(offsets).toEqual([0, 0, 200, 0, 200]);
    expect(state.items.map(row => row.id)).toEqual(['0', '200']);
  });
  it('keeps loaded notices after an older-page failure', async () => {
    let state = empty;
    const feed = createNotificationFeed(async offset => {
      if (offset) throw new Error('offline');
      return { items: [notice('1')], unreadCount: 1, hasMore: true };
    }, 200, next => { state = next; });
    await feed.reload();
    await feed.loadMore();
    expect(state.items.map(row => row.id)).toEqual(['1']);
    expect(state.loadingMore).toBe(false);
    expect(state.hasMore).toBe(true);
  });
  it('never publishes a previous account read after disposal', async () => {
    let finish: ((page: NoticePage) => void) | undefined;
    let state = empty;
    const feed = createNotificationFeed(() => new Promise(resolve => { finish = resolve; }), 200, next => { state = next; });
    const read = feed.reload();
    feed.dispose();
    finish?.({ items: [notice('private')], unreadCount: 7, hasMore: false });
    await read;
    expect(state.items).toEqual([]);
    expect(state.unreadCount).toBe(0);
  });
  it('discards a slow stale read when a newer read finishes', async () => {
    let finish: ((page: NoticePage) => void) | undefined;
    let calls = 0;
    let state = empty;
    const feed = createNotificationFeed(() => {
      calls++;
      if (calls === 1) return new Promise(resolve => { finish = resolve; });
      return Promise.resolve({ items: [notice('latest')], unreadCount: 2, hasMore: false });
    }, 200, next => { state = next; });
    const old = feed.reload();
    await feed.reload();
    finish?.({ items: [notice('old')], unreadCount: 8, hasMore: false });
    await old;
    expect(state.items.map(row => row.id)).toEqual(['latest']);
    expect(state.unreadCount).toBe(2);
  });
  it('deduplicates page boundaries and keeps message alerts out of the bell', async () => {
    let state = empty;
    const feed = createNotificationFeed(async offset => ({
      items: offset ? [notice('1'), { ...notice('message'), type: 'like', link: '/messages/group/id' }] : [notice('1')],
      unreadCount: 1, hasMore: offset === 0,
    }), 200, next => { state = next; });
    await feed.reload();
    await feed.loadMore();
    expect(state.items.map(row => row.id)).toEqual(['1']);
  });
});