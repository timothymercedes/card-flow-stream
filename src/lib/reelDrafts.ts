// Reel drafts, kept on this device so closing the page, refreshing or losing the connection never loses
// the work. A draft holds the chosen video, its preview frame and every setting. Drafts are private to
// the member who made them: nothing here is sent anywhere until Publish, and another account on the same
// device can neither list nor open them.
import type { ReelRating } from "./reelCreator";

export const MAX_REEL_DRAFTS = 20;
export const REEL_DRAFTS_CHANGED = "pb:reel-drafts-changed";
export type ReelDraftAudience = "public" | "followers" | "friends" | "only_me";
export type ReelDraftRecord = {
  id: string; userId: string; createdAt: number; updatedAt: number;
  caption: string; tags: string; categories: string[]; rating: ReelRating | null; audience: ReelDraftAudience; comments: boolean; step: number;
  video: Blob | null; videoName: string | null; seconds: number | null; poster: Blob | null;
};
export type ReelDraftBackend = { all(): Promise<ReelDraftRecord[]>; put(draft: ReelDraftRecord): Promise<void>; delete(id: string): Promise<void> };

export const newReelDraft = (userId: string, id: string, now: number): ReelDraftRecord => ({
  id, userId, createdAt: now, updatedAt: now, caption: "", tags: "", categories: [], rating: null, audience: "public", comments: true, step: 0,
  video: null, videoName: null, seconds: null, poster: null,
});
/** Nothing chosen or typed yet: not worth keeping, so opening the screen never litters My Drafts. */
export const isEmptyReelDraft = (d: ReelDraftRecord) => !d.video && !d.caption.trim() && !d.tags.trim() && !d.categories.length && !d.rating;

export function createReelDraftStore(backend: ReelDraftBackend | null, now: () => number = Date.now, changed: () => void = () => {}) {
  const mine = async (userId: string) => (backend ? (await backend.all()).filter((d) => d.userId === userId) : []);
  return {
    available: !!backend,
    /** This member's drafts, most recently saved first. */
    async list(userId: string): Promise<ReelDraftRecord[]> { return (await mine(userId)).sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id)); },
    async get(userId: string, id: string): Promise<ReelDraftRecord | null> { return (await mine(userId)).find((d) => d.id === id) ?? null; },
    /** Saving the same draft again replaces it, so there is one draft per Reel however often it is saved. */
    async save(userId: string, draft: ReelDraftRecord): Promise<ReelDraftRecord> {
      if (!backend) throw new Error("This browser can't keep drafts. Keep this page open until you publish.");
      if (!userId || draft.userId !== userId) throw new Error("This draft belongs to another account.");
      const all = await mine(userId);
      if (!all.some((d) => d.id === draft.id) && all.length >= MAX_REEL_DRAFTS) throw new Error(`You have ${MAX_REEL_DRAFTS} saved drafts. Delete one to save another.`);
      const saved = { ...draft, updatedAt: now() };
      await backend.put(saved); changed();
      return saved;
    },
    async remove(userId: string, id: string): Promise<boolean> {
      if (!backend || !(await mine(userId)).some((d) => d.id === id)) return false;
      await backend.delete(id); changed();
      return true;
    },
  };
}
export type ReelDraftStore = ReturnType<typeof createReelDraftStore>;

export function memoryReelDraftBackend(): ReelDraftBackend {
  const rows = new Map<string, ReelDraftRecord>();
  return { async all() { return [...rows.values()]; }, async put(d) { rows.set(d.id, d); }, async delete(id) { rows.delete(id); } };
}

const DB = "pullbid-reel-drafts", STORE = "drafts";
/** Null where the browser has no IndexedDB. Session storage is never used: it cannot hold a video. */
export function browserReelDraftBackend(): ReelDraftBackend | null {
  if (typeof indexedDB === "undefined") return null;
  let db: Promise<IDBDatabase> | null = null;
  const open = () => (db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "id" }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Storage unavailable"));
    req.onblocked = () => reject(new Error("Storage unavailable"));
  }).catch((e) => { db = null; throw e; }));
  const done = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Storage unavailable"));
    tx.onabort = () => reject(tx.error?.name === "QuotaExceededError" ? new Error("This device is out of space for drafts. Delete a draft or free some space.") : tx.error ?? new Error("Storage unavailable"));
  });
  return {
    async all() {
      const d = await open();
      return new Promise<ReelDraftRecord[]>((resolve, reject) => { const req = d.transaction(STORE).objectStore(STORE).getAll() as IDBRequest<ReelDraftRecord[]>; req.onsuccess = () => resolve(req.result ?? []); req.onerror = () => reject(req.error); });
    },
    async put(draft) { const d = await open(); const tx = d.transaction(STORE, "readwrite"); tx.objectStore(STORE).put(draft); await done(tx); },
    async delete(id) { const d = await open(); const tx = d.transaction(STORE, "readwrite"); tx.objectStore(STORE).delete(id); await done(tx); },
  };
}

/** The app's one draft store. Other parts of the app hear about changes through the window event. */
export const reelDrafts = createReelDraftStore(browserReelDraftBackend(), Date.now, () => { if (typeof window !== "undefined") window.dispatchEvent(new Event(REEL_DRAFTS_CHANGED)); });
