import { createServerFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
import type { FeedProfilePost } from './feedProfilePosts';

// Public endpoint: the viewer comes only from a verified bearer token and every
// audience, follow and block rule is re-derived on the server for each request.
export const loadFeedProfilePosts = createServerFn({ method: 'POST' })
  .handler(async (): Promise<{ posts: FeedProfilePost[] }> => {
    const request = getRequest();
    const s = await import('./personalProfileVisitor.server');
    // A closed release gate simply means no profile posts in the feed.
    try { s.assertIsolatedPersonalProfile(request); } catch { return { posts: [] }; }
    const db = await s.admin();
    const { loadFeedProfilePostsFor } = await import('./feedProfilePosts.server');
    return { posts: await loadFeedProfilePostsFor(db, await s.optionalViewer(db, request)) };
  });
