import { describe, expect, it } from 'vitest';
import { sealedOrigin, sealedPath, albumDeleteCheck } from '@/lib/memberPhotoAlbum';
import { removeAlbumPicture, setAlbumPictureVisibility, sealHiddenPictures } from '@/lib/memberPhotoAlbum.server';

const U = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222';
type Row = Record<string, any>;
/** A small stand-in for the server's database and file storage. */
function world(opts: { rpc?: boolean } = {}) {
  const tables: Record<string, Row[]> = { member_media_history: [], member_media_deletions: [], profiles: [{ id: U, avatar_url: null, store_logo_url: null, banner_url: null }], posts: [], personal_social_media: [], storage_media_bindings: [] };
  const files = new Set<string>();
  const from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = []; let op: 'select' | 'update' | 'delete' = 'select', patch: Row = {};
    const hit = () => (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
    const run = () => {
      const rows = hit();
      if (op === 'update') rows.forEach((r) => Object.assign(r, patch));
      if (op === 'delete') tables[table] = tables[table]!.filter((r) => !rows.includes(r));
      return { data: rows.map((r) => ({ ...r })), count: rows.length, error: null };
    };
    const q: any = {
      select: () => q, update: (p: Row) => { op = 'update'; patch = p; return q; }, delete: () => { op = 'delete'; return q; },
      eq: (k: string, v: any) => { filters.push((r) => r[k] === v); return q; }, is: (k: string, v: any) => { filters.push((r) => (r[k] ?? null) === v); return q; },
      like: (k: string, v: string) => { filters.push((r) => String(r[k] ?? '').startsWith(v.replace(/%$/, ''))); return q; },
      in: (k: string, v: any[]) => { filters.push((r) => v.includes(r[k])); return q; }, limit: () => q,
      maybeSingle: async () => { const r = run(); return { data: r.data[0] ?? null, error: null }; },
      then: (f: any, g: any) => Promise.resolve(run()).then(f, g),
    };
    return q;
  };
  const storage = { from: (bucket: string) => ({
    download: async (path: string) => files.has(`${bucket}/${path}`) ? { data: new Blob(['x'], { type: 'image/jpeg' }), error: null } : { data: null, error: { message: 'missing' } },
    upload: async (path: string) => { files.add(`${bucket}/${path}`); return { data: {}, error: null }; },
    remove: async (paths: string[]) => { paths.forEach((p) => files.delete(`${bucket}/${p}`)); return { data: [], error: null }; },
  }) };
  const rpc = async (fn: string, a: Row) => {
    if (!opts.rpc || fn !== 'delete_member_media') return { data: null, error: { code: 'PGRST202' } };
    const r = tables['member_media_history']!.find((x) => x.id === a['_id'] && x.user_id === a['_user']);
    if (!r || r.is_current) return { data: false, error: null };
    tables['member_media_deletions']!.push({ bucket: r.bucket, object_path: r.object_path });
    if (a['_origin_bucket']) tables['member_media_deletions']!.push({ bucket: a['_origin_bucket'], object_path: a['_origin_path'] });
    tables['member_media_history'] = tables['member_media_history']!.filter((x) => x !== r);
    return { data: true, error: null };
  };
  const add = (over: Row = {}) => { const r = { id: 'p1', user_id: U, kind: 'profile_picture', bucket: 'avatars', object_path: `${U}/avatar-1.jpg`, is_current: false, visibility: 'public', ...over }; tables['member_media_history']!.push(r); files.add(`${r.bucket}/${r.object_path}`); return r; };
  return { db: { from, storage, rpc } as any, tables, files, add, row: () => tables['member_media_history']![0] };
}
const HIDDEN = `${U}/hidden.avatars.avatar-1.jpg`;

describe('a hidden picture leaves public storage', () => {
  it('names the private place from the public one and back, and refuses anything else', () => {
    expect(sealedPath(U, 'avatars', `${U}/avatar-1.jpg`)).toBe(HIDDEN);
    expect(sealedOrigin(U, HIDDEN)).toEqual({ bucket: 'avatars', path: `${U}/avatar-1.jpg` });
    expect(sealedPath(U, 'avatars', `${OTHER}/avatar-1.jpg`)).toBeNull();
    expect(sealedPath(U, 'vault-images', `${U}/card.jpg`)).toBeNull();
    expect(sealedPath(U, 'avatars', `${U}/sub/a.jpg`)).toBeNull();
    expect(sealedOrigin(OTHER, HIDDEN)).toBeNull();
    expect(sealedOrigin(U, `${U}/hidden.vault-images.a.jpg`)).toBeNull();
    expect(sealedOrigin(U, `${U}/cover.jpg`)).toBeNull();
  });
  it('hiding removes the public file, so its direct address stops working, and keeps a private copy for the owner', async () => {
    const w = world(); w.add();
    expect(await setAlbumPictureVisibility(w.db, U, 'p1', 'private')).toEqual({ ok: true, address: 'closed' });
    expect(w.files.has(`avatars/${U}/avatar-1.jpg`)).toBe(false);
    expect(w.files.has(`personal-profile-media/${HIDDEN}`)).toBe(true);
    expect(w.row()).toMatchObject({ bucket: 'personal-profile-media', object_path: HIDDEN, visibility: 'private' });
  });
  it('showing it again puts the same file back at the same address', async () => {
    const w = world(); w.add();
    await setAlbumPictureVisibility(w.db, U, 'p1', 'private');
    expect(await setAlbumPictureVisibility(w.db, U, 'p1', 'public')).toEqual({ ok: true, address: 'open' });
    expect(w.files.has(`avatars/${U}/avatar-1.jpg`)).toBe(true);
    expect(w.files.has(`personal-profile-media/${HIDDEN}`)).toBe(false);
    expect(w.row()).toMatchObject({ bucket: 'avatars', object_path: `${U}/avatar-1.jpg`, visibility: 'public' });
  });
  it("a picture the member's own Community post still shows is hidden from Photos but its file is left alone", async () => {
    const w = world(); w.add();
    process.env['SUPABASE_URL'] = 'https://x.example';
    w.tables['posts']!.push({ id: 'post', user_id: U, image_url: `https://x.example/storage/v1/object/public/avatars/${U}/avatar-1.jpg`, deleted_at: null, activity_kind: null });
    expect(await setAlbumPictureVisibility(w.db, U, 'p1', 'private')).toEqual({ ok: true, address: 'in_use' });
    expect(w.files.has(`avatars/${U}/avatar-1.jpg`)).toBe(true);
    expect(w.row()).toMatchObject({ bucket: 'avatars', visibility: 'private' });
  });
  it("a store-opening or store-design post that still shows the picture keeps the file where it is; the picture's own announcement does not", async () => {
    const w = world(); w.add({ kind: 'store_logo', bucket: 'listing-images', object_path: `${U}/store-logo-1.jpg` });
    process.env['SUPABASE_URL'] = 'https://x.example';
    const shown = `https://x.example/storage/v1/object/public/listing-images/${U}/store-logo-1.jpg`;
    w.tables['posts']!.push({ id: 'own', user_id: U, image_url: shown, deleted_at: null, activity_kind: 'store_logo' });
    w.tables['posts']!.push({ id: 'design', user_id: U, image_url: `${shown}?v=3`, deleted_at: null, activity_kind: 'store_design' });
    expect((await setAlbumPictureVisibility(w.db, U, 'p1', 'private')).address).toBe('in_use');
    expect(w.files.has(`listing-images/${U}/store-logo-1.jpg`)).toBe(true);
    w.tables['posts'] = w.tables['posts']!.filter((p) => p.id !== 'design');
    expect((await setAlbumPictureVisibility(w.db, U, 'p1', 'private')).address).toBe('closed');
  });
  it('a picture attached to another record (a listing) is left where it is', async () => {
    const w = world(); w.add();
    w.tables['storage_media_bindings']!.push({ bucket_id: 'avatars', object_path: `${U}/avatar-1.jpg`, parent_table: 'listings', parent_id: 'l1' });
    expect((await setAlbumPictureVisibility(w.db, U, 'p1', 'private')).address).toBe('in_use');
    expect(w.files.has(`avatars/${U}/avatar-1.jpg`)).toBe(true);
  });
  it("the picture's own automatic announcement does not keep the file public", async () => {
    const w = world(); w.add();
    w.tables['storage_media_bindings']!.push({ bucket_id: 'avatars', object_path: `${U}/avatar-1.jpg`, parent_table: 'posts', parent_id: 'auto' });
    expect((await setAlbumPictureVisibility(w.db, U, 'p1', 'private')).address).toBe('closed');
  });
  it('the picture in use is never hidden or moved, and nobody changes another member\'s picture', async () => {
    const w = world(); w.add({ is_current: true });
    expect((await setAlbumPictureVisibility(w.db, U, 'p1', 'private')).ok).toBe(false);
    expect((await setAlbumPictureVisibility(w.db, OTHER, 'p1', 'private')).ok).toBe(false);
    expect(w.files.has(`avatars/${U}/avatar-1.jpg`)).toBe(true);
    expect(w.row()).toMatchObject({ visibility: 'public', bucket: 'avatars' });
  });
  it('a picture removed without a replacement (already private) is closed on the next visit', async () => {
    const w = world(); w.add({ visibility: 'private' }); w.add({ id: 'p2', object_path: `${U}/avatar-2.jpg` });
    expect(await sealHiddenPictures(w.db, U)).toBe(1);
    expect(w.files.has(`avatars/${U}/avatar-1.jpg`)).toBe(false);
    expect(w.files.has(`avatars/${U}/avatar-2.jpg`)).toBe(true);
  });
  it('when the file cannot be moved the picture is still hidden and the owner is told', async () => {
    const w = world(); w.add(); w.files.clear();
    expect(await setAlbumPictureVisibility(w.db, U, 'p1', 'private')).toEqual({ ok: true, address: 'pending' });
    expect(w.row()).toMatchObject({ visibility: 'private', bucket: 'avatars' });
  });
});

describe('a deleted picture is recorded for good', () => {
  it('the owner may delete a hidden picture', () => {
    expect(albumDeleteCheck({ user_id: U, bucket: 'personal-profile-media', object_path: HIDDEN, is_current: false, kind: 'profile_picture' }, U, false, false)).toEqual({ ok: true, removeFile: true });
    expect(albumDeleteCheck({ user_id: U, bucket: 'personal-profile-media', object_path: `${U}/post-photo.jpg`, is_current: false, kind: 'profile_picture' }, U, false, false).ok).toBe(false);
  });
  it('deleting writes the permanent record and removes the file', async () => {
    const w = world({ rpc: true }); w.add();
    expect(await removeAlbumPicture(w.db, U, 'p1')).toEqual({ ok: true, fileRemoved: true });
    expect(w.tables['member_media_history']).toHaveLength(0);
    expect(w.tables['member_media_deletions']).toEqual([{ bucket: 'avatars', object_path: `${U}/avatar-1.jpg` }]);
    expect(w.files.size).toBe(0);
  });
  it('deleting a hidden picture records both its private place and the public one it came from', async () => {
    const w = world({ rpc: true }); w.add();
    await setAlbumPictureVisibility(w.db, U, 'p1', 'private');
    expect((await removeAlbumPicture(w.db, U, 'p1')).ok).toBe(true);
    expect(w.tables['member_media_deletions']).toEqual([{ bucket: 'personal-profile-media', object_path: HIDDEN }, { bucket: 'avatars', object_path: `${U}/avatar-1.jpg` }]);
    expect(w.files.size).toBe(0);
  });
  it('before the database change is applied, deleting works as it did', async () => {
    const w = world(); w.add();
    expect(await removeAlbumPicture(w.db, U, 'p1')).toEqual({ ok: true, fileRemoved: true });
    expect(w.tables['member_media_history']).toHaveLength(0);
  });
  it('the picture in use is still never deleted', async () => {
    const w = world({ rpc: true }); w.add({ is_current: true });
    expect((await removeAlbumPicture(w.db, U, 'p1')).ok).toBe(false);
    expect(w.tables['member_media_deletions']).toHaveLength(0);
    expect(w.files.size).toBe(1);
  });
});
