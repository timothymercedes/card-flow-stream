import { describe, expect, it } from 'vitest';
import { removePersonalPost, retainedPhotoPath, type RemovalPorts } from './personalPostRemoval.server';

const U = 'user-1', P = 'post-1';
function setup(over: Partial<RemovalPorts> = {}, photos = [`${U}/posts/a.jpg`, `${U}/posts/b.jpg`]) {
  const log = { copied: [] as string[], discarded: [] as string[], archived: null as Record<string, string> | null, erased: [] as string[] };
  const ports: RemovalPorts = {
    ready: async () => true, photos: async () => photos,
    copy: async (_f, to) => { log.copied.push(to); return true; },
    discard: async paths => { log.discarded.push(...paths); },
    archive: async (_id, moved) => { log.archived = moved; return true; },
    eraseTextPost: async id => { log.erased.push(id); },
    ...over,
  };
  return { ports, log };
}

describe('deleting a profile post keeps a staff copy', () => {
  it('copies every photo to the staff-only place, archives the post, then removes the member copies', async () => {
    const { ports, log } = setup();
    expect(await removePersonalPost(ports, U, P)).toBe('removed');
    expect(log.archived).toEqual({ [`${U}/posts/a.jpg`]: `retained/${U}/${P}/a.jpg`, [`${U}/posts/b.jpg`]: `retained/${U}/${P}/b.jpg` });
    expect(log.discarded).toEqual([`${U}/posts/a.jpg`, `${U}/posts/b.jpg`]);
    expect(log.erased).toEqual([]);
  });
  it('keeps staff copies outside every member folder', () => {
    expect(retainedPhotoPath(U, P, `${U}/posts/a.jpg`).split('/')[0]).toBe('retained');
  });
  it('leaves the post untouched when a photo cannot be copied', async () => {
    let n = 0;
    const { ports, log } = setup({ copy: async () => ++n === 1 });
    expect(await removePersonalPost(ports, U, P)).toBe('failed');
    expect(log.archived).toBeNull();
    expect(log.discarded).toEqual([`retained/${U}/${P}/a.jpg`]);
  });
  it('removes only the staff copies, never the member photos, when the database step refuses', async () => {
    const { ports, log } = setup({ archive: async () => false });
    expect(await removePersonalPost(ports, U, P)).toBe('failed');
    expect(log.discarded).toEqual([`retained/${U}/${P}/a.jpg`, `retained/${U}/${P}/b.jpg`]);
  });
  it('does not delete a photo post while the database step is absent', async () => {
    const { ports, log } = setup({ ready: async () => false });
    expect(await removePersonalPost(ports, U, P)).toBe('not_ready');
    expect(log.copied).toEqual([]); expect(log.discarded).toEqual([]); expect(log.erased).toEqual([]);
  });
  it('still deletes a words-only post while the database step is absent', async () => {
    const { ports, log } = setup({ ready: async () => false }, []);
    expect(await removePersonalPost(ports, U, P)).toBe('removed');
    expect(log.erased).toEqual([P]);
  });
  it('archives a words-only post once the database step exists', async () => {
    const { ports, log } = setup({}, []);
    expect(await removePersonalPost(ports, U, P)).toBe('removed');
    expect(log.archived).toEqual({}); expect(log.erased).toEqual([]);
  });
});
