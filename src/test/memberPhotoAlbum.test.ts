import { describe, expect, it } from 'vitest';
import { albumChanges, albumDeleteCheck, avatarPathFromUrl, historyPictureViewable, ownedPicturePath, restoredVisibility, storeIsPublic } from '@/lib/memberPhotoAlbum';

const U = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222';
const BASE = 'https://x.example';
const url = (path: string) => `${BASE}/storage/v1/object/public/avatars/${path}`;

describe('profile-picture album', () => {
  it("recognises a picture in the member's own folder", () => {
    expect(avatarPathFromUrl(url(`${U}/avatar-1.jpg`), U, BASE)).toBe(`${U}/avatar-1.jpg`);
    expect(avatarPathFromUrl(`${url(`${U}/avatar-1.jpg`)}?v=2`, U, BASE)).toBe(`${U}/avatar-1.jpg`);
  });
  it("never accepts another member's folder, another bucket, an outside address or a path trick", () => {
    expect(avatarPathFromUrl(url(`${OTHER}/avatar-1.jpg`), U, BASE)).toBeNull();
    expect(avatarPathFromUrl(`${BASE}/storage/v1/object/public/listing-images/${U}/a.jpg`, U, BASE)).toBeNull();
    expect(avatarPathFromUrl('https://lh3.googleusercontent.com/a/photo', U, BASE)).toBeNull();
    expect(avatarPathFromUrl(url(`${U}/../${OTHER}/a.jpg`), U, BASE)).toBeNull();
    expect(avatarPathFromUrl(url(`${U}/sub/a.jpg`), U, BASE)).toBeNull();
    expect(avatarPathFromUrl(null, U, BASE)).toBeNull();
  });

  it('a replaced picture stays in Photos for visitors and the new one is added', () => {
    const r = albumChanges([{ id: 'old', object_path: `${U}/avatar-1.jpg`, is_current: true, visibility: 'private' }], `${U}/avatar-2.jpg`);
    expect(r.changes).toEqual([{ id: 'old', is_current: false, visibility: 'public' }]);
    expect(r.add).toBe(`${U}/avatar-2.jpg`);
  });
  it('a picture removed without a replacement goes private', () => {
    const r = albumChanges([{ id: 'old', object_path: `${U}/avatar-1.jpg`, is_current: true, visibility: 'public' }], null);
    expect(r.changes).toEqual([{ id: 'old', is_current: false, visibility: 'private' }]);
    expect(r.add).toBeNull();
  });
  it('earlier pictures keep whatever the member chose, and nothing changes when the album is already right', () => {
    const rows = [
      { id: 'now', object_path: `${U}/avatar-3.jpg`, is_current: true, visibility: 'public' },
      { id: 'hidden', object_path: `${U}/avatar-1.jpg`, is_current: false, visibility: 'private' },
      { id: 'shown', object_path: `${U}/avatar-2.jpg`, is_current: false, visibility: 'public' },
    ];
    expect(albumChanges(rows, `${U}/avatar-3.jpg`)).toEqual({ changes: [], add: null });
  });
  it('going back to an earlier picture marks it in use without adding it twice', () => {
    const rows = [
      { id: 'a', object_path: `${U}/avatar-1.jpg`, is_current: false, visibility: 'private' },
      { id: 'b', object_path: `${U}/avatar-2.jpg`, is_current: true, visibility: 'public' },
    ];
    const r = albumChanges(rows, `${U}/avatar-1.jpg`);
    expect(r.add).toBeNull();
    expect(r.changes).toEqual([{ id: 'a', is_current: true }, { id: 'b', is_current: false, visibility: 'public' }]);
  });

  const row = { user_id: U, bucket: 'avatars', object_path: `${U}/avatar-1.jpg`, is_current: false };
  it('the owner can delete an earlier picture and its file goes too', () => {
    expect(albumDeleteCheck(row, U, false, false)).toEqual({ ok: true, removeFile: true });
  });
  it('the picture in use can never be deleted from Photos', () => {
    expect(albumDeleteCheck({ ...row, is_current: true }, U, false, false).ok).toBe(false);
    expect(albumDeleteCheck(row, U, true, false).ok).toBe(false);
  });
  it("nobody deletes another member's picture", () => {
    expect(albumDeleteCheck(row, OTHER, false, false)).toEqual({ ok: false, reason: 'Picture not found.' });
    expect(albumDeleteCheck(null, U, false, false).ok).toBe(false);
  });
  it('a picture still shown by a Community post leaves Photos but its file stays for that post', () => {
    expect(albumDeleteCheck(row, U, false, true)).toEqual({ ok: true, removeFile: false });
  });
  it("a file outside the member's own folder is never removed, and private-storage pictures are refused", () => {
    expect(albumDeleteCheck({ ...row, object_path: `${OTHER}/avatar-1.jpg` }, U, false, false)).toEqual({ ok: true, removeFile: false });
    expect(albumDeleteCheck({ ...row, bucket: 'personal-profile-media' }, U, false, false).ok).toBe(false);
  });

  it('an earlier cover photo can be deleted by its owner, other private-storage pictures cannot', () => {
    const cover = { ...row, bucket: 'personal-profile-media', kind: 'cover_photo' };
    expect(albumDeleteCheck(cover, U, false, false)).toEqual({ ok: true, removeFile: true });
    expect(albumDeleteCheck(cover, U, true, false).ok).toBe(false);
    expect(albumDeleteCheck({ ...cover, kind: 'profile_picture' }, U, false, false).ok).toBe(false);
  });
});

describe('picture history for store logos, banners and recovered pictures', () => {
  const storeUrl = (path: string) => `${BASE}/storage/v1/object/public/listing-images/${path}`;
  it("recognises a store picture only in the seller's own folder of the store bucket", () => {
    expect(ownedPicturePath(storeUrl(`${U}/store-logo-1.jpg`), U, BASE, 'listing-images')).toBe(`${U}/store-logo-1.jpg`);
    expect(ownedPicturePath(storeUrl(`${OTHER}/store-logo-1.jpg`), U, BASE, 'listing-images')).toBeNull();
    expect(ownedPicturePath(url(`${U}/avatar-1.jpg`), U, BASE, 'listing-images')).toBeNull();
  });
  it('a replaced store logo stays public, like a replaced profile picture', () => {
    const r = albumChanges([{ id: 'old', object_path: `${U}/store-logo-1.jpg`, is_current: true, visibility: 'private' }], `${U}/store-logo-2.jpg`);
    expect(r.changes).toEqual([{ id: 'old', is_current: false, visibility: 'public' }]);
  });
  it('a picture replaced by one kept at an outside address still stays public, and nothing is added', () => {
    const r = albumChanges([{ id: 'old', object_path: `${U}/avatar-1.jpg`, is_current: true, visibility: 'public' }], null, true);
    expect(r).toEqual({ changes: [{ id: 'old', is_current: false, visibility: 'public' }], add: null });
  });
  it('recovered pictures return with the visibility they had in use', () => {
    expect(restoredVisibility({ kind: 'profile_picture', bucket: 'avatars', fileExists: true }, false)).toBe('public');
    expect(restoredVisibility({ kind: 'store_logo', bucket: 'listing-images', fileExists: true }, true)).toBe('public');
    expect(restoredVisibility({ kind: 'store_banner', bucket: 'listing-images', fileExists: true }, true)).toBe('public');
  });
  it('deleted pictures, private-storage pictures and pictures of a store that was never public stay private', () => {
    expect(restoredVisibility({ kind: 'profile_picture', bucket: 'avatars', fileExists: false }, true)).toBe('private');
    expect(restoredVisibility({ kind: 'cover_photo', bucket: 'personal-profile-media', fileExists: true }, true)).toBe('private');
    expect(restoredVisibility({ kind: 'profile_picture', bucket: 'personal-profile-media', fileExists: true }, true)).toBe('private');
    expect(restoredVisibility({ kind: 'store_logo', bucket: 'listing-images', fileExists: true }, false)).toBe('private');
  });
  it('store pictures count as public only for an approved seller', () => {
    expect(storeIsPublic({ is_seller: true, seller_status: 'approved' })).toBe(true);
    expect(storeIsPublic({ is_seller: true, seller_status: 'pending' })).toBe(false);
    expect(storeIsPublic({ is_seller: false, seller_status: 'approved' })).toBe(false);
    expect(storeIsPublic(null)).toBe(false);
  });
  it('an earlier cover photo opens only for someone who may see that profile, and the owner sees all their own', () => {
    const cover = { kind: 'cover_photo', bucket: 'personal-profile-media', visibility: 'public', is_current: false };
    expect(historyPictureViewable(cover, { isOwner: false, storeApproved: false, profileVisible: true })).toBe(true);
    expect(historyPictureViewable(cover, { isOwner: false, storeApproved: true, profileVisible: false })).toBe(false);
    expect(historyPictureViewable({ ...cover, visibility: 'private' }, { isOwner: true, storeApproved: false, profileVisible: false })).toBe(true);
    expect(historyPictureViewable({ ...cover, visibility: 'private' }, { isOwner: false, storeApproved: false, profileVisible: true })).toBe(false);
  });
});
