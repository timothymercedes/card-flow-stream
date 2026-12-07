import { createServerFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
import { z } from 'zod';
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

/** Reels, one page at a time. Same gate and the same per-request audience checks as the feed above. */
export const loadReelPosts = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => z.object({ before: z.string().datetime({ offset: true }).nullable().default(null) }).parse(input ?? {}))
  .handler(async ({ data }): Promise<{ posts: FeedProfilePost[]; nextBefore: string | null }> => {
    const request = getRequest();
    const s = await import('./personalProfileVisitor.server');
    try { s.assertIsolatedPersonalProfile(request); } catch { return { posts: [], nextBefore: null }; }
    const db = await s.admin();
    const { loadReelPostsFor } = await import('./feedProfilePosts.server');
    return loadReelPostsFor(db, await s.optionalViewer(db, request), data.before);
  });
