import { describe, expect, it } from 'vitest';
import { categoryCounts, inCategory, isPersonalPhotoPost, mergeGalleryRecords, photoKey, type GalleryRecord } from './photoGallery';

const base = 'https://x.supabase.co/storage/v1/object/public';
const rec = (over: Partial<GalleryRecord>): GalleryRecord => ({ key: 'k', uses: ['uploaded'], inUse: [], date: null, hidden: false, image: 'img', engagement: null, actions: [], ...over });

describe('Vault and product pictures never appear in Photos', () => {
  it.each(['vault_item', 'vault_announcement', 'trade', 'merchandise', 'store_design', 'profile_picture', 'store_logo'])('leaves out an automatic %s post', (kind) => {
    expect(isPersonalPhotoPost({ image_url: `${base}/avatars/u/feed/a.jpg`, activity_kind: kind })).toBe(false);
  });
  it('leaves out a Vault picture a member shared to Community by hand', () => {
    expect(isPersonalPhotoPost({ image_url: `${base}/vault-images/u/card.jpg`, activity_kind: null })).toBe(false);
  });
  it('keeps a photo the member uploaded themselves, and leaves out videos and text posts', () => {
    expect(isPersonalPhotoPost({ image_url: `${base}/avatars/u/feed/a.jpg`, activity_kind: null })).toBe(true);
    expect(isPersonalPhotoPost({ image_url: `${base}/avatars/u/feed/a.mp4`, activity_kind: null })).toBe(false);
    expect(isPersonalPhotoPost({ image_url: null })).toBe(false);
  });
});

describe('one gallery entry per stored picture', () => {
  it('gives a storage address and its bucket and path the same identity', () => {
    expect(photoKey({ url: `${base}/avatars/u/my%20pic.jpg?v=2` })).toBe(photoKey({ bucket: 'avatars', path: 'u/my pic.jpg' }));
  });
  it('joins two records of the same file, keeping both uses, the original date and the first picture', () => {
    const out = mergeGalleryRecords([
      rec({ key: 'a', uses: ['profile_picture'], inUse: ['profile_picture'], date: '2026-12-16T00:00:00Z', image: 'slot', actions: [{ key: 'replace' }] }),
      rec({ key: 'a', uses: ['store_logo'], date: '2026-12-01T00:00:00Z', image: 'history', hidden: true, actions: [{ key: 'replace' }, { key: 'share' }], engagement: { source: 'feed', postId: 'p', allowComments: true } }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ uses: ['profile_picture', 'store_logo'], inUse: ['profile_picture'], date: '2026-12-01T00:00:00Z', image: 'slot', hidden: false });
    expect(out[0]!.actions.map((a) => a.key)).toEqual(['replace', 'share']);
    expect(out[0]!.engagement?.postId).toBe('p');
  });
  it('shows a joined picture under each of its categories and counts it once in All Photos', () => {
    const out = mergeGalleryRecords([rec({ key: 'a', uses: ['profile_picture'] }), rec({ key: 'a', uses: ['store_logo'] }), rec({ key: 'b' })]);
    expect(categoryCounts(out)).toEqual({ all: 2, profile_picture: 1, cover_photo: 0, store_logo: 1, store_banner: 0, uploaded: 1 });
    expect(out.filter((r) => inCategory(r, 'store_logo')).map((r) => r.key)).toEqual(['a']);
    expect(out.filter((r) => inCategory(r, 'all'))).toHaveLength(2);
  });
  it('drops a record that has no picture of its own and orders newest first with unknown dates last', () => {
    const out = mergeGalleryRecords([rec({ key: 'none', image: null }), rec({ key: 'old', date: '2026-01-01T00:00:00Z' }), rec({ key: 'unknown' }), rec({ key: 'new', date: '2026-12-01T00:00:00Z' })]);
    expect(out.map((r) => r.key)).toEqual(['new', 'old', 'unknown']);
  });
});
