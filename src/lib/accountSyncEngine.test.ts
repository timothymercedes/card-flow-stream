import { beforeEach, describe, expect, it } from "vitest";
import { forgetRecent } from "@/lib/recentRead";
import { startAccountSync, type AccountSyncStatus } from "@/lib/accountSyncEngine";
import { savedCollectionsKey, SAVED_COLLECTIONS_CHANGED } from "@/lib/accountSyncStores";

const U = "user-1";
function device(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
}
/** Stand-in for the account table: rows by kind, or a table that does not exist. */
function account(rows: Record<string, unknown> = {}, missing = false) {
  const writes: { kind: string; payload: unknown }[] = [];
  const failure = missing ? { code: "PGRST205", message: "not found" } : null;
  const client = { from: () => ({
    select: () => ({ eq: () => ({ eq: (_: string, kind: string) => ({ maybeSingle: async () => ({ data: failure || !(kind in rows) ? null : { payload: rows[kind] }, error: failure }) }) }) }),
    upsert: async (row: { kind: string; payload: unknown }) => { if (!failure) { rows[row.kind] = row.payload; writes.push(row); } return { error: failure }; },
  }) };
  return { client, rows, writes };
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const grails = [{ id: "c1", name: "Grails", itemKeys: [] }];

describe("account sync engine", () => {
  // Each case is its own member session: the short shared memory of recent reads starts empty.
  beforeEach(() => forgetRecent("synced:"));
  it("a new device receives the account copy and the page is told to re-read it", async () => {
    const acc = account({ saved_collections: grails }); const dev = device(); const events = new EventTarget();
    let announced = 0; events.addEventListener(SAVED_COLLECTIONS_CHANGED, () => { announced++; });
    const seen: AccountSyncStatus[] = [];
    const sync = startAccountSync({ client: acc.client, userId: U, storage: dev, events, onStatus: (s) => seen.push(s) });
    await sync.ready; sync.stop();
    expect(JSON.parse(dev.data.get(savedCollectionsKey(U)) ?? 'null')).toEqual(grails);
    expect(announced).toBe(1);
    expect(seen.at(-1)).toBe("on");
    expect(acc.writes).toEqual([]);
  });
  it("choices made before account saving existed are uploaded once, not lost", async () => {
    const acc = account(); const dev = device({ [savedCollectionsKey(U)]: JSON.stringify(grails) });
    const sync = startAccountSync({ client: acc.client, userId: U, storage: dev, events: new EventTarget(), onStatus: () => {} });
    await sync.ready; await sync.refresh(); sync.stop();
    expect(acc.writes).toEqual([{ user_id: U, kind: "saved_collections", payload: grails }]);
  });
  it("a change on the device is sent to the account shortly after", async () => {
    const acc = account({ saved_collections: grails }); const dev = device(); const events = new EventTarget();
    const sync = startAccountSync({ client: acc.client, userId: U, storage: dev, events, onStatus: () => {}, delayMs: 5 });
    await sync.ready;
    const next = [...grails, { id: "c2", name: "Rookies", itemKeys: ["marketplace:abc"] }];
    dev.setItem(savedCollectionsKey(U), JSON.stringify(next)); events.dispatchEvent(new Event(SAVED_COLLECTIONS_CHANGED));
    await wait(30); sync.stop();
    expect(acc.rows["saved_collections"]).toEqual(next);
    expect(acc.writes).toHaveLength(1);
  });
  it("a second device then receives that change on its next refresh", async () => {
    const acc = account({ saved_collections: grails }); const second = device();
    const sync = startAccountSync({ client: acc.client, userId: U, storage: second, events: new EventTarget(), onStatus: () => {} });
    await sync.ready;
    acc.rows["saved_collections"] = [{ id: "c9", name: "From phone", itemKeys: [] }];
    await sync.refresh(); sync.stop();
    expect(JSON.parse(second.data.get(savedCollectionsKey(U)) ?? '[]')[0]?.name).toBe("From phone");
  });
  it("before approval nothing is sent and the status says so", async () => {
    const acc = account({}, true); const dev = device({ [savedCollectionsKey(U)]: JSON.stringify(grails) }); const events = new EventTarget();
    const seen: AccountSyncStatus[] = [];
    const sync = startAccountSync({ client: acc.client, userId: U, storage: dev, events, onStatus: (s) => seen.push(s), delayMs: 5 });
    await sync.ready; events.dispatchEvent(new Event(SAVED_COLLECTIONS_CHANGED)); await wait(30); sync.stop();
    expect(seen).toEqual(["off"]);
    expect(acc.writes).toEqual([]);
    expect(JSON.parse(dev.data.get(savedCollectionsKey(U)) ?? 'null')).toEqual(grails);
  });
  it('keeps a refused local edit through refresh and retries it before reading older account data', async () => {
    const acc = account({ saved_collections: grails }); let refuse = false;
    const client = { from: () => ({ ...acc.client.from(), upsert: async (row: { kind: string; payload: unknown }) => refuse ? { error: { code: '503', message: 'Temporary refusal' } } : acc.client.from().upsert(row) }) };
    const dev = device(); const events = new EventTarget(); const seen: AccountSyncStatus[] = [];
    const sync = startAccountSync({ client, userId: U, storage: dev, events, onStatus: value => seen.push(value), delayMs: 1 });
    await sync.ready;
    const next = [{ id: 'c2', name: 'Unsaved choice', itemKeys: ['reel:video-1'] }];
    refuse = true; dev.setItem(savedCollectionsKey(U), JSON.stringify(next)); events.dispatchEvent(new Event(SAVED_COLLECTIONS_CHANGED));
    await wait(15); expect(seen.at(-1)).toBe('error');
    await sync.refresh();
    expect(JSON.parse(dev.getItem(savedCollectionsKey(U)) ?? 'null')).toEqual(next);
    expect(acc.rows['saved_collections']).toEqual(grails);
    expect(seen.at(-1)).toBe('error');
    refuse = false; await sync.refresh(); sync.stop();
    expect(acc.rows['saved_collections']).toEqual(next);
    expect(seen.at(-1)).toBe('on');
  });
  it('does not report account saving as on after a refused initial read', async () => {
    const seen: AccountSyncStatus[] = [];
    const client = { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { code: '503', message: 'Read refused' } }) }) }) }) }) };
    const sync = startAccountSync({ client, userId: U, storage: device(), events: new EventTarget(), onStatus: value => seen.push(value) });
    await sync.ready; sync.stop();
    expect(seen.at(-1)).toBe('error'); expect(seen).not.toContain('on');
  });
  it('reopening a device retries its marked unsaved edit instead of replacing it with the account copy', async () => {
    const next = [{ id: 'c2', name: 'Recovered after close', itemKeys: ['post:private-reference'] }];
    const dev = device({ [savedCollectionsKey(U)]: JSON.stringify(next), [`pb-account-sync-pending-${U}`]: JSON.stringify(['saved_collections']) });
    const acc = account({ saved_collections: grails });
    const sync = startAccountSync({ client: acc.client, userId: U, storage: dev, events: new EventTarget(), onStatus: () => {} });
    await sync.ready; sync.stop();
    expect(acc.rows['saved_collections']).toEqual(next);
    expect(JSON.parse(dev.getItem(savedCollectionsKey(U)) ?? 'null')).toEqual(next);
    expect(JSON.parse(dev.getItem(`pb-account-sync-pending-${U}`) ?? 'null')).toEqual([]);
  });
  it('serializes two edits so a delayed earlier write cannot replace the later choice', async () => {
    const acc = account({ saved_collections: grails }); const events = new EventTarget(); const dev = device();
    let release: (() => void) | undefined; let writes = 0;
    const client = { from: () => ({ ...acc.client.from(), upsert: async (row: { kind: string; payload: unknown }) => {
      writes++;
      if (writes === 1) await new Promise<void>(resolve => { release = resolve; });
      return acc.client.from().upsert(row);
    } }) };
    const sync = startAccountSync({ client, userId: U, storage: dev, events, onStatus: () => {}, delayMs: 1 });
    await sync.ready;
    const first = [{ id: 'c1', name: 'First edit', itemKeys: [] }];
    const latest = [{ id: 'c1', name: 'Latest edit', itemKeys: [] }];
    dev.setItem(savedCollectionsKey(U), JSON.stringify(first)); events.dispatchEvent(new Event(SAVED_COLLECTIONS_CHANGED)); await wait(10);
    dev.setItem(savedCollectionsKey(U), JSON.stringify(latest)); events.dispatchEvent(new Event(SAVED_COLLECTIONS_CHANGED)); await wait(10);
    expect(writes).toBe(1);
    if (!release) throw new Error('First write never started'); release();
    await wait(25); sync.stop();
    expect(writes).toBe(2); expect(acc.rows['saved_collections']).toEqual(latest);
  });
});
