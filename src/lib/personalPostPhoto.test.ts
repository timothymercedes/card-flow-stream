import { describe, expect, it } from 'vitest';
import { MAX_POST_PHOTOS, personalPhotoPostInput, postPhotoPath, postPhotoPathOwned, postPhotoProblem } from './personalPostPhoto';
import { publishPhotoPost, type PhotoPostPorts } from './personalPostPhoto.server';

const ME = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222';
const file = (n: number) => postPhotoPath(ME, `00000000-0000-4000-8000-00000000000${n}`, 'jpg');
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const post = (paths: string[], id?: string) => personalPhotoPostInput.parse({ ...(id ? { id } : {}), caption: 'Logo', audience: 'public', paths });

function world(over: Partial<PhotoPostPorts> = {}) {
  const log = { discarded: [] as string[], posts: [] as string[], attached: [] as string[], removedPosts: [] as string[], checked: 0 };
  const ports: PhotoPostPorts = {
    download: async () => JPEG,
    discard: async paths => { log.discarded.push(...paths); },
    check: async () => { log.checked++; return { status: 'approved', category: 'logo', reason: null }; },
    attached: async () => false,
    photosOn: async () => 0,
    savePost: async (_f, id) => { const saved = id ?? 'new-post'; log.posts.push(saved); return saved; },
    attach: async (_id, paths) => { log.attached.push(...paths); return true; },
    detach: async (_id, paths) => { log.attached = log.attached.filter(path => !paths.includes(path)); return true; },
    removePost: async id => { log.removedPosts.push(id); },
    ...over,
  };
  return { ports, log };
}

describe('profile photo posts', () => {
  it('posts only after every photo passed the check', async () => {
    const { ports, log } = world();
    expect(await publishPhotoPost(ports, ME, post([file(1), file(2)]))).toEqual({ ok: true, id: 'new-post' });
    expect(log.checked).toBe(2); expect(log.attached).toEqual([file(1), file(2)]); expect(log.discarded).toEqual([]);
  });
  it('a refused photo posts nothing and removes every upload', async () => {
    let n = 0;
    const { ports, log } = world({ check: async () => ++n === 2 ? { status: 'rejected', category: 'nudity', reason: 'not suitable' } : { status: 'approved', category: null, reason: null } });
    const res = await publishPhotoPost(ports, ME, post([file(1), file(2)]));
    expect(res).toEqual({ ok: false, reason: "A photo can't be posted: not suitable." });
    expect(log.posts).toEqual([]); expect(log.attached).toEqual([]); expect(log.discarded).toEqual([file(1), file(2)]);
  });
  it('a check that cannot run is never treated as approval', async () => {
    const { ports, log } = world({ check: async () => ({ status: 'pending', category: null, reason: null }) });
    expect((await publishPhotoPost(ports, ME, post([file(1)]))).ok).toBe(false);
    expect(log.posts).toEqual([]); expect(log.attached).toEqual([]);
  });
  it('trusts the stored bytes, not the file name', async () => {
    const { ports, log } = world({ download: async () => new Uint8Array([0x4d, 0x5a, 0x90, 0]) });
    expect(await publishPhotoPost(ports, ME, post([file(1)]))).toEqual({ ok: false, reason: 'Choose JPG, PNG or WebP photos.' });
    expect(log.checked).toBe(0); expect(log.posts).toEqual([]);
  });
  it("refuses another member's upload before reading anything", async () => {
    const { ports, log } = world();
    await expect(publishPhotoPost(ports, OTHER, post([file(1)]))).rejects.toThrow('Upload not found');
    expect(log.checked).toBe(0); expect(log.discarded).toEqual([]);
  });
  it('never re-uses or removes an upload that is already attached', async () => {
    const { ports, log } = world({ attached: async () => true });
    await expect(publishPhotoPost(ports, ME, post([file(1)]))).rejects.toThrow('Upload not found');
    expect(log.discarded).toEqual([]);
  });
  it('removes a new post whose photos could not be attached', async () => {
    const { ports, log } = world({ attach: async () => false });
    expect((await publishPhotoPost(ports, ME, post([file(1)]))).ok).toBe(false);
    expect(log.removedPosts).toEqual(['new-post']); expect(log.discarded).toEqual([file(1)]);
  });
  it('rolls back only newly added photos if an existing post edit fails', async () => {
    const id = '33333333-3333-4333-8333-333333333333';
    const { ports, log } = world({ savePost: async () => { throw new Error('save failed'); } });
    log.attached.push('original-photo.jpg');
    expect((await publishPhotoPost(ports, ME, post([file(1)], id))).ok).toBe(false);
    expect(log.attached).toEqual(['original-photo.jpg']);
    expect(log.discarded).toEqual([file(1)]);
    expect(log.removedPosts).toEqual([]);
  });
  it('keeps bound photo files when rollback cannot be confirmed', async () => {
    const id = '33333333-3333-4333-8333-333333333333';
    const { ports, log } = world({ savePost: async () => { throw new Error('save failed'); }, detach: async () => false });
    expect((await publishPhotoPost(ports, ME, post([file(1)], id))).ok).toBe(false);
    expect(log.discarded).toEqual([]);
    expect(log.removedPosts).toEqual([]);
  });
  it(`keeps a post to ${MAX_POST_PHOTOS} photos and refuses a post that is not the caller's`, async () => {
    const id = '33333333-3333-4333-8333-333333333333';
    const full = world({ photosOn: async () => MAX_POST_PHOTOS });
    expect(await publishPhotoPost(full.ports, ME, post([file(1)], id))).toEqual({ ok: false, reason: `A post can hold up to ${MAX_POST_PHOTOS} photos.` });
    const foreign = world({ photosOn: async () => null });
    expect((await publishPhotoPost(foreign.ports, ME, post([file(1)], id))).ok).toBe(false);
    expect(foreign.log.attached).toEqual([]); expect(foreign.log.posts).toEqual([]);
  });
  it('accepts only post photos in the member\'s own folder', () => {
    expect(postPhotoPathOwned(file(1), ME)).toBe(true);
    expect(postPhotoPathOwned(file(1), OTHER)).toBe(false);
    expect(postPhotoPathOwned(`${ME}/avatar-1.jpg`, ME)).toBe(false);
    expect(personalPhotoPostInput.safeParse({ caption: 'x', audience: 'public', paths: [`${ME}/../x.jpg`] }).success).toBe(false);
    expect(personalPhotoPostInput.safeParse({ caption: 'x', audience: 'public', paths: [] }).success).toBe(false);
  });
  it('sends videos to Reels and limits type, size and count before uploading', () => {
    const ok = { type: 'image/png', size: 1000 };
    expect(postPhotoProblem([ok])).toBeNull();
    expect(postPhotoProblem([{ type: 'video/mp4', size: 1000 }])).toMatch(/Reels/);
    expect(postPhotoProblem([{ type: 'image/gif', size: 1000 }])).toMatch(/JPG/);
    expect(postPhotoProblem([{ type: 'image/png', size: 9 * 1024 * 1024 }])).toMatch(/8 MB/);
    expect(postPhotoProblem(Array(MAX_POST_PHOTOS + 1).fill(ok))).toMatch(/up to/);
    expect(postPhotoProblem([ok], MAX_POST_PHOTOS)).toMatch(/up to/);
  });
  it('a photo post needs no words, but a words-only post does', async () => {
    const { candidatePost } = await import('./personalProfileCandidate');
    expect(personalPhotoPostInput.safeParse({ caption: '   ', audience: 'public', paths: [`${ME}/post-11111111-1111-4111-8111-111111111111.jpg`] }).success).toBe(true);
    expect(candidatePost.safeParse({ caption: '   ', audience: 'public' }).success).toBe(false);
  });
});
