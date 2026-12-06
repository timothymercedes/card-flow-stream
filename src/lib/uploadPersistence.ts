// Keeps unfinished uploads (the task and its files) in this device's IndexedDB so they can continue
// after a refresh or after the app is closed. Session storage is never used: it cannot hold media.
import type { UploadFiles, UploadPersistence, UploadTask } from "./uploadManager";

const DB = "pullbid-uploads", TASKS = "tasks", FILES = "files";
export const UPLOAD_KEEP_MS = 48 * 60 * 60 * 1000;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains(TASKS)) db.createObjectStore(TASKS, { keyPath: "id" }); if (!db.objectStoreNames.contains(FILES)) db.createObjectStore(FILES); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Storage unavailable"));
    req.onblocked = () => reject(new Error("Storage unavailable"));
  });
}
const done = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error ?? new Error("Storage full")); });
const read = <T,>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

/** Null where the browser has no IndexedDB (uploads then run only while the page stays open). */
export function browserUploadPersistence(): UploadPersistence | null {
  if (typeof indexedDB === "undefined") return null;
  let db: Promise<IDBDatabase> | null = null;
  const get = () => (db ??= open().catch((e) => { db = null; throw e; }));
  return {
    async load(userId) {
      const d = await get();
      const all = await read(d.transaction(TASKS).objectStore(TASKS).getAll() as IDBRequest<UploadTask[]>);
      const cutoff = Date.now() - UPLOAD_KEEP_MS;
      const mine: Array<{ task: UploadTask; files: UploadFiles }> = [];
      // Another member's files, and anything old, never stay on a shared device.
      const drop = all.filter((t) => t.userId !== userId || t.createdAt < cutoff || t.status === "completed" || t.status === "cancelled");
      for (const task of all) {
        if (drop.includes(task)) continue;
        const files = (await read(d.transaction(FILES).objectStore(FILES).get(task.id) as IDBRequest<UploadFiles | undefined>)) ?? {};
        mine.push({ task, files });
      }
      if (drop.length) { const tx = d.transaction([TASKS, FILES], "readwrite"); for (const t of drop) { tx.objectStore(TASKS).delete(t.id); tx.objectStore(FILES).delete(t.id); } await done(tx).catch(() => {}); }
      return mine.sort((a, b) => a.task.createdAt - b.task.createdAt);
    },
    async save(task, files) {
      const d = await get();
      const tx = d.transaction(files ? [TASKS, FILES] : [TASKS], "readwrite");
      tx.objectStore(TASKS).put(task);
      if (files) tx.objectStore(FILES).put(files, task.id);
      await done(tx);
    },
    async remove(id) {
      const d = await get();
      const tx = d.transaction([TASKS, FILES], "readwrite");
      tx.objectStore(TASKS).delete(id); tx.objectStore(FILES).delete(id);
      await done(tx);
    },
  };
}
