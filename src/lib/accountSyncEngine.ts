// The account sync engine (client-safe, no browser globals of its own so it is tested directly).
// Account copy wins when a device opens; a device holding choices the account lacks uploads them once; a change
// made on the device is sent shortly after and is never overwritten by an older account copy on its way in.
import { readSynced, writeSynced, type SyncClient } from "@/lib/accountSync";
import { SYNC_STORES, readDevice, valuesToAccount, writeDevice, type SyncStore } from "@/lib/accountSyncStores";

export type AccountSyncStatus = "checking" | "on" | "off";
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
  let stopped = false; let available = true;
  const synced = new Map<string, string>(); const timers = new Map<string, Timer>();
  const off = () => { available = false; onStatus("off"); };

  async function push(store: SyncStore) {
    const device = readDevice(store, userId, storage);
    if (!device || stopped) return;
    const text = JSON.stringify(device);
    if (synced.get(store.kind) === text) return;
    const result = await writeSynced(client, userId, store.kind, valuesToAccount(store, userId, device));
    if (result === "ok") synced.set(store.kind, text);
    else if (result === "unavailable") off();
  }
  async function pull(store: SyncStore) {
    const answer = await readSynced(client, userId, store.kind);
    if (stopped) return;
    if (answer.status === "unavailable") return off();
    if (answer.status === "error") return;
    onStatus("on");
    if (answer.payload === null) return push(store);
    if (timers.has(store.kind)) return;
    const before = JSON.stringify(readDevice(store, userId, storage));
    const written = JSON.stringify(writeDevice(store, userId, answer.payload, storage));
    synced.set(store.kind, written);
    if (written !== before) events.dispatchEvent(new Event(store.event));
  }
  async function refresh() {
    for (const store of SYNC_STORES) { if (stopped || !available) return; await pull(store); }
  }
  const handlers = SYNC_STORES.map((store) => {
    const handler = () => {
      if (!available || stopped) return;
      // The engine's own write to the device announces itself too: that is not a change to send.
      if (JSON.stringify(readDevice(store, userId, storage)) === synced.get(store.kind)) return;
      const waiting = timers.get(store.kind); if (waiting) clearTimeout(waiting);
      timers.set(store.kind, setTimeout(() => { timers.delete(store.kind); void push(store); }, env.delayMs ?? 800));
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
