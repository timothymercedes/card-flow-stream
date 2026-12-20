import { isMessagingNotice } from './messageRules';
import type { Notice } from './notificationCenter';

export type NoticeFeedState = {
  items: Notice[]; unreadCount: number; loading: boolean; loadingMore: boolean;
  error: string | null; hasMore: boolean;
};
export type NoticePage = { items: Notice[]; unreadCount: number; hasMore: boolean };
type ReadPage = (offset: number, size: number) => Promise<NoticePage>;

/** One account/session per instance. Disposal invalidates every outstanding read. */
/** `shown` is what this member was last shown; it stays on screen while the first read runs and is then replaced. */
export function createNotificationFeed(readPage: ReadPage, pageSize: number, changed: (state: NoticeFeedState) => void, shown?: NoticeFeedState | null) {
  let state: NoticeFeedState = shown ? { ...shown, loading: false, loadingMore: false, error: null } : { items: [], unreadCount: 0, loading: true, loadingMore: false, error: null, hasMore: false };
  let version = 0;
  let disposed = false;
  let pages = 1;
  let pending = false;
  const publish = (next: NoticeFeedState) => { state = next; changed(state); };

  async function read(more: boolean) {
    if (disposed || (more && (pending || !state.hasMore))) return;
    const request = ++version;
    const target = pages + (more ? 1 : 0);
    pending = true;
    publish({ ...state, loading: state.items.length === 0 && !more, loadingMore: more, error: null });
    try {
      const rows: Notice[] = [];
      let unreadCount = state.unreadCount;
      let hasMore = false;
      let completedPages = 0;
      for (let page = 0; page < target; page++) {
        const result = await readPage(page * pageSize, pageSize);
        if (disposed || request !== version) return;
        rows.push(...result.items);
        if (page === 0) unreadCount = result.unreadCount;
        hasMore = result.hasMore;
        completedPages++;
        if (!hasMore) break;
      }
      pages = completedPages;
      const unique = new Map(rows.filter(row => !isMessagingNotice(row)).map(row => [row.id, row]));
      publish({ items: [...unique.values()], unreadCount, loading: false, loadingMore: false, error: null, hasMore });
    } catch {
      if (disposed || request !== version) return;
      publish({ ...state, loading: false, loadingMore: false, error: 'Notifications couldn’t load. Please try again.' });
    } finally {
      if (request === version) pending = false;
    }
  }
  return {
    reload: () => read(false),
    loadMore: () => read(true),
    dispose: () => { disposed = true; version++; },
  };
}