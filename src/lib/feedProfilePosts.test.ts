import { describe, expect, it } from 'vitest';
import { projectFeedProfilePosts, type RawFeedProfilePost } from './feedProfilePosts';

const me = 'me', ana = 'ana', ben = 'ben';
const post = (id: string, user_id: string, audience: string, day = 1): RawFeedProfilePost => ({ id, user_id, caption: id, audience, allow_comments: true, created_at: `2026-12-0${day}T00:00:00Z`, collectible_id: null });
const base = {
  identities: [{ user_id: ana, audience: 'public' }, { user_id: ben, audience: 'only_me' }, { user_id: me, audience: 'only_me' }],
  usernames: [{ id: ana, username: 'ana' }, { id: ben, username: 'ben' }, { id: me, username: 'me' }],
  media: [], blocked: [], follows: [], closeFriends: [],
};
const ids = (r: { id: string }[]) => r.map(p => p.id);

describe('profile posts in the community feed', () => {
  const posts = [post('pub', ana, 'public', 4), post('fol', ana, 'followers', 3), post('fri', ana, 'friends', 2), post('priv', ana, 'only_me', 1)];

  it('shows visitors and members only public posts', () => {
    expect(ids(projectFeedProfilePosts({ ...base, viewerId: null, posts }))).toEqual(['pub']);
    expect(ids(projectFeedProfilePosts({ ...base, viewerId: me, posts }))).toEqual(['pub']);
  });

  it('adds follower and close-friend posts only for those viewers', () => {
    expect(ids(projectFeedProfilePosts({ ...base, viewerId: me, posts, follows: [ana] }))).toEqual(['pub', 'fol']);
    expect(ids(projectFeedProfilePosts({ ...base, viewerId: me, posts, follows: [ana], closeFriends: [ana] }))).toEqual(['pub', 'fol', 'fri']);
    // A close friend who stopped following loses both.
    expect(ids(projectFeedProfilePosts({ ...base, viewerId: me, posts, closeFriends: [ana] }))).toEqual(['pub']);
  });

  it('never shows "Only me" posts to anyone but the author', () => {
    const all = projectFeedProfilePosts({ ...base, viewerId: ana, posts });
    expect(ids(all)).toEqual(['pub', 'fol', 'fri', 'priv']);
    expect(all.every(p => p.mine)).toBe(true);
  });

  it('hides everything between blocked people', () => {
    expect(projectFeedProfilePosts({ ...base, viewerId: me, posts, follows: [ana], blocked: [ana] })).toEqual([]);
  });

  it('keeps posts from a private profile, or one with no profile setup, off the feed', () => {
    expect(projectFeedProfilePosts({ ...base, viewerId: me, posts: [post('b', ben, 'public')], follows: [ben] })).toEqual([]);
    expect(projectFeedProfilePosts({ ...base, identities: [], viewerId: me, posts: [post('a', ana, 'public')] })).toEqual([]);
    // The author still sees their own.
    expect(ids(projectFeedProfilePosts({ ...base, viewerId: ben, posts: [post('b', ben, 'public')] }))).toEqual(['b']);
  });

  it('attaches only photos the viewer may see', () => {
    const media = [
      { id: 'm1', post_id: 'pub', slot: 'post', kind: 'image', photo_visibility: 'inherit' },
      { id: 'm2', post_id: 'pub', slot: 'post', kind: 'image', photo_visibility: 'only_me' },
      { id: 'm3', post_id: 'priv', slot: 'post', kind: 'image', photo_visibility: 'public' },
    ];
    expect(projectFeedProfilePosts({ ...base, viewerId: me, posts, media })[0]?.media).toEqual([{ id: 'm1', kind: 'image' }]);
    expect(projectFeedProfilePosts({ ...base, viewerId: ana, posts, media })[0]?.media.map(m => m.id)).toEqual(['m1', 'm2']);
  });

  it('orders newest first', () => {
    expect(ids(projectFeedProfilePosts({ ...base, viewerId: null, posts: [post('old', ana, 'public', 1), post('new', ana, 'public', 5)] }))).toEqual(['new', 'old']);
  });
});
