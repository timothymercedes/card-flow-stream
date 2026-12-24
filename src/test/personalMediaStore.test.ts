import { describe, expect, it } from 'vitest';
import { createMediaStore, type MediaState } from '@/lib/personalMediaStore';

function setup() {
  const revoked: string[] = []; let n = 0; let hidden = false; let recheck: () => void = () => undefined; let watching = 0;
  const store = createMediaStore({
    createUrl: () => `blob:${++n}`, revokeUrl: (u) => { revoked.push(u); }, hidden: () => hidden,
    watch: (r) => { recheck = r; watching++; return () => { watching--; }; },
  });
  return { store, revoked, setHidden: (v: boolean) => { hidden = v; }, recheck: () => recheck(), watching: () => watching };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('personal media store', () => {
  it('downloads once for several cards showing the same picture', async () => {
    const t = setup(); let loads = 0;
    const load = async () => { loads++; return new Blob(['x']); };
    const seen: MediaState[][] = [[], [], []];
    const offs = seen.map((list) => t.store.subscribe('viewer|a', load, (s) => list.push(s)));
    await tick();
    expect(loads).toBe(1);
    for (const list of seen) expect(list.at(-1)).toEqual({ url: 'blob:1', unavailable: false });
    offs.forEach((off) => off());
  });
  it('keeps accounts apart and asks the server again once nobody shows the picture', async () => {
    const t = setup(); let loads = 0;
    const load = async () => { loads++; return new Blob(['x']); };
    const off = t.store.subscribe('viewer-1|a', load, () => undefined);
    const other = t.store.subscribe('viewer-2|a', load, () => undefined);
    await tick();
    expect(loads).toBe(2);
    off(); other();
    expect(t.revoked).toEqual(['blob:1', 'blob:2']);
    expect(t.store.size()).toBe(0); expect(t.watching()).toBe(0);
    const again = t.store.subscribe('viewer-1|a', load, () => undefined);
    await tick();
    expect(loads).toBe(3);
    again();
  });
  it('reports a refused picture as unavailable and never shows bytes for it', async () => {
    const t = setup(); const seen: MediaState[] = [];
    const off = t.store.subscribe('v|a', async () => null, (s) => seen.push(s));
    await tick();
    expect(seen.at(-1)).toEqual({ url: null, unavailable: true });
    off();
  });
  it('drops the bytes while the page is hidden and withdraws a picture the server refuses on recheck', async () => {
    const t = setup(); const seen: MediaState[] = []; let allowed = true;
    const off = t.store.subscribe('v|a', async () => (allowed ? new Blob(['x']) : null), (s) => seen.push(s));
    await tick();
    t.setHidden(true); t.recheck();
    expect(seen.at(-1)).toEqual({ url: null, unavailable: false });
    expect(t.revoked).toEqual(['blob:1']);
    t.setHidden(false); allowed = false; t.recheck(); await tick();
    expect(seen.at(-1)).toEqual({ url: null, unavailable: true });
    off();
  });
});
