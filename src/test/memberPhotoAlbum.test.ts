import { describe, expect, it } from 'vitest';
import { albumChanges, albumDeleteCheck, avatarPathFromUrl } from '@/lib/memberPhotoAlbum';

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
});
