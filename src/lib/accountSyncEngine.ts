// The account sync engine (client-safe, no browser globals of its own so it is tested directly).
// Account copy wins when a device opens; a device holding choices the account lacks uploads them once; a change
// made on the device is sent shortly after and is never overwritten by an older account copy on its way in.
import { readSynced, writeSynced, type SyncClient } from "@/lib/accountSync";
import { SYNC_STORES, readDevice, valuesToAccount, writeDevice, type SyncStore } from "@/lib/accountSyncStores";

export type AccountSyncStatus = "checking" | "saving" | "on" | "off" | "error";
type Timer = ReturnType<typeof setTimeout>;
export type SyncEnvironment = {
  client: SyncClient;
  userId: string;
  storage: Pick<Storage, "getItem" | "setItem">;
  /** Where the stores announce their changes (the window in the app). */
  events: Pick<EventTarget, "addEventListener" | "removeEventListener" | "dispatchEvent">;
  onStatus: (status: AccountSyncStatus) => void;
  delayMs?: number;
};

export function startAccountSync(env: SyncEnvironment) {
  const { client, userId, storage, events, onStatus } = env;
  let stopped = false; let available = true; let initialized = false;
  const synced = new Map<string, string>(); const timers = new Map<string, Timer>();
  const dirty = new Set<string>(); const failed = new Set<string>();
  const pendingKey = `pb-account-sync-pending-${userId}`;
  try {
    const saved: unknown = JSON.parse(storage.getItem(pendingKey) ?? '[]');
    if (Array.isArray(saved)) for (const kind of saved) if (SYNC_STORES.some(store => store.kind === kind)) dirty.add(kind);
  } catch { /* An unreadable marker never exposes another member's choices. */ }
  const sending = new Map<string, Promise<void>>();
  let lastStatus: AccountSyncStatus | undefined;
  const announce = () => {
    if (stopped) return;
    try { storage.setItem(pendingKey, JSON.stringify([...dirty])); } catch { /* Device storage is optional. */ }
    const next: AccountSyncStatus = !available ? 'off' : failed.size ? 'error' : dirty.size || timers.size || sending.size ? 'saving' : initialized ? 'on' : 'checking';
    if (lastStatus !== next) { lastStatus = next; onStatus(next); }
  };
  const off = () => { available = false; announce(); };

  function push(store: SyncStore): Promise<void> {
    const pending = sending.get(store.kind);
    if (pending) return pending;
    const work = (async () => {
      const device = readDevice(store, userId, storage);
      if (!device || stopped || !available) return;
      const text = JSON.stringify(device);
      if (synced.get(store.kind) === text) { dirty.delete(store.kind); return; }
      dirty.add(store.kind); announce();
      const result = await writeSynced(client, userId, store.kind, valuesToAccount(store, userId, device)).catch(() => 'error' as const);
      if (stopped) return;
      if (result === 'ok') {
        synced.set(store.kind, text); failed.delete(store.kind);
        if (JSON.stringify(readDevice(store, userId, storage)) === text) dirty.delete(store.kind);
      } else if (result === 'unavailable') off();
      else failed.add(store.kind);
    })().finally(() => {
      sending.delete(store.kind);
      if (!stopped && available && dirty.has(store.kind) && !failed.has(store.kind) && !timers.has(store.kind)) {
        timers.set(store.kind, setTimeout(() => { timers.delete(store.kind); void push(store); }, env.delayMs ?? 800));
      }
      announce();
    });
    sending.set(store.kind, work);
    return work;
  }
  async function pull(store: SyncStore, fresh: boolean) {
    // A refused write stays on this device until it is confirmed; an old account read must not erase it.
    if (dirty.has(store.kind) || timers.has(store.kind) || sending.has(store.kind)) {
      await push(store);
      return;
    }
    const answer = await readSynced(client, userId, store.kind, fresh).catch(() => ({ status: 'error' as const }));
    if (stopped) return;
    if (answer.status === "unavailable") return off();
    if (answer.status === "error") { failed.add(store.kind); announce(); return; }
    failed.delete(store.kind);
    if (answer.payload === null) return push(store);
    if (dirty.has(store.kind) || timers.has(store.kind) || sending.has(store.kind)) return;
    const before = JSON.stringify(readDevice(store, userId, storage));
    const written = JSON.stringify(writeDevice(store, userId, answer.payload, storage));
    synced.set(store.kind, written);
    if (written !== before) events.dispatchEvent(new Event(store.event));
  }
  async function refresh() {
    // The first read may share the page's recent answer; every later refresh asks the account again.
    const fresh = initialized;
    for (const store of SYNC_STORES) { if (stopped || !available) return; await pull(store, fresh); }
    initialized = true; announce();
  }
  const handlers = SYNC_STORES.map((store) => {
    const handler = () => {
      if (!available || stopped) return;
      // The engine's own write to the device announces itself too: that is not a change to send.
      if (JSON.stringify(readDevice(store, userId, storage)) === synced.get(store.kind)) return;
      dirty.add(store.kind);
      const waiting = timers.get(store.kind); if (waiting) clearTimeout(waiting);
      timers.set(store.kind, setTimeout(() => { timers.delete(store.kind); void push(store); }, env.delayMs ?? 800));
      announce();
    };
    events.addEventListener(store.event, handler);
    return [store.event, handler] as const;
  });
  const first = refresh();
  return {
    /** Resolves when the first read of every store has finished. */
    ready: first,
    refresh: () => (available && !stopped ? refresh() : Promise.resolve()),
    stop: () => {
      stopped = true;
      handlers.forEach(([event, handler]) => events.removeEventListener(event, handler));
      timers.forEach((timer) => clearTimeout(timer)); timers.clear();
    },
  };
}
