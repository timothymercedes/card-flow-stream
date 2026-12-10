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

describe('removing one photo from a published post', () => {
  const setup = (o: Partial<{ media: number; words: boolean; copy: boolean; record: boolean; detach: boolean; mine: boolean }> = {}) => {
    const log: string[] = [];
    const ports = {
      async photo() { return o.mine === false ? null : { postId: 'p1', path: 'u1/post-a.jpg' }; },
      async remaining() { return { media: o.media ?? 1, words: o.words ?? false }; },
      async copy(_f: string, to: string) { log.push(`copy:${to}`); return o.copy !== false; },
      async discard(paths: string[]) { log.push(`discard:${paths.join(',')}`); },
      async record(e: { failed?: boolean }) { log.push(e.failed ? 'record-failed' : 'record'); return o.record !== false; },
      async detach() { log.push('detach'); return o.detach !== false; },
    };
    return { log, run: () => import('./personalPostRemoval.server').then(m => m.removePostPhoto(ports, 'u1', 'm1')) };
  };
  it('keeps a staff copy and a record before the photo leaves the post', async () => {
    const t = setup(); expect(await t.run()).toEqual({ ok: true });
    expect(t.log).toEqual(['copy:retained/u1/p1/post-a.jpg', 'record', 'detach', 'discard:u1/post-a.jpg']);
  });
  it('refuses the last photo of a post without words', async () => {
    const t = setup({ media: 0, words: false }); expect(await t.run()).toMatchObject({ ok: false }); expect(t.log).toEqual([]);
  });
  it('allows the last photo when the post still has words', async () => { expect(await setup({ media: 0, words: true }).run()).toEqual({ ok: true }); });
  it("never touches another member's photo", async () => { const t = setup({ mine: false }); expect(await t.run()).toMatchObject({ ok: false }); expect(t.log).toEqual([]); });
  it('changes nothing when the record cannot be written', async () => {
    const t = setup({ record: false }); expect(await t.run()).toMatchObject({ ok: false });
    expect(t.log).toEqual(['copy:retained/u1/p1/post-a.jpg', 'record', 'discard:retained/u1/p1/post-a.jpg']);
  });
  it('keeps the photo on the post when removal fails', async () => {
    const t = setup({ detach: false }); expect(await t.run()).toMatchObject({ ok: false });
    expect(t.log).not.toContain('discard:u1/post-a.jpg');
  });
});
