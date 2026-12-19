// Unfinished posts, kept on this device so closing the page, refreshing or losing the connection never loses
// the words or the chosen photo or video. One draft per composer per account; nothing is sent anywhere until
// the member posts, and another account on the same device can neither read nor replace it.
export const COMPOSER_DRAFT_KINDS = ["post", "listing", "vault"] as const;
export type ComposerDraftKind = (typeof COMPOSER_DRAFT_KINDS)[number];
export const COMPOSER_DRAFTS_CHANGED = "pb:composer-drafts-changed";
export type ComposerDraftFile = { name: string; type: string; blob: Blob };
export type ComposerDraft = { key: string; userId: string; kind: ComposerDraftKind; updatedAt: number; fields: Record<string, unknown>; files: ComposerDraftFile[] };
export type ComposerDraftBackend = { get(key: string): Promise<ComposerDraft | null>; all(): Promise<ComposerDraft[]>; put(draft: ComposerDraft): Promise<void>; delete(key: string): Promise<void> };

export const composerDraftKey = (userId: string, kind: ComposerDraftKind) => `${userId}:${kind}`;
/** The fields of a post draft, read defensively: a draft written by an older version never breaks the composer. */
export function postDraftFields(fields: Record<string, unknown>): { caption: string; allowComments: boolean } {
  return { caption: typeof fields["caption"] === "string" ? fields["caption"].slice(0, 5000) : "", allowComments: fields["allowComments"] !== false };
}
/** The text, choices and already uploaded photo addresses of an unfinished listing. Prices and photos are rechecked when it is created. */
export const LISTING_DRAFT_TEXT = ["title", "desc", "tcgNumber", "tcgSet", "tcgYear", "condition", "buyNowPrice", "auctionStart", "auctionDays", "shippingPrice", "shippingPreset", "weightOz", "shipMode", "cardShip", "category", "department", "stock"] as const;
export const LISTING_DRAFT_FLAGS = ["enableBuyNow", "enableAuction", "enableOffers", "enableTrades", "envelopeStiff"] as const;
export type ListingDraftFields = { text: Partial<Record<(typeof LISTING_DRAFT_TEXT)[number], string>>; flags: Partial<Record<(typeof LISTING_DRAFT_FLAGS)[number], boolean>>; dims: { l: string; w: string; h: string } | null; photos: string[]; productDetails: Record<string, unknown> | null };
export function listingDraftFields(fields: Record<string, unknown>): ListingDraftFields {
  const text: ListingDraftFields["text"] = {}, flags: ListingDraftFields["flags"] = {};
  for (const k of LISTING_DRAFT_TEXT) { const v = fields[k]; if (typeof v === "string") text[k] = v.slice(0, k === "desc" ? 5000 : 300); }
  for (const k of LISTING_DRAFT_FLAGS) { const v = fields[k]; if (typeof v === "boolean") flags[k] = v; }
  const d = fields["dims"] as Record<string, unknown> | null | undefined;
  const dims = d && typeof d === "object" && ["l", "w", "h"].every((k) => typeof d[k] === "string") ? { l: String(d["l"]).slice(0, 12), w: String(d["w"]).slice(0, 12), h: String(d["h"]).slice(0, 12) } : null;
  const photos = Array.isArray(fields["photos"]) ? fields["photos"].filter((v): v is string => typeof v === "string" && /^https:\/\//.test(v)).slice(0, 10) : [];
  const pd = fields["productDetails"];
  const productDetails = pd && typeof pd === "object" && !Array.isArray(pd) && JSON.stringify(pd).length <= 20_000 ? (pd as Record<string, unknown>) : null;
  return { text, flags, dims, photos, productDetails };
}
/** An unfinished "Add any item" Vault entry. It stays on this device only; values are the owner's own private figures. */
export type VaultDraftFields = { name: string; category: string; condition: string; value: string; paid: string; desc: string; photo: string | null; intents: string[] };
export function vaultDraftFields(fields: Record<string, unknown>): VaultDraftFields {
  const text = (k: string, max: number) => (typeof fields[k] === "string" ? (fields[k] as string).slice(0, max) : "");
  const photo = typeof fields["photo"] === "string" && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(fields["photo"]) && fields["photo"].length <= 1_500_000 ? fields["photo"] : null;
  const intents = Array.isArray(fields["intents"]) ? fields["intents"].filter((v): v is string => typeof v === "string").slice(0, 6) : [];
  return { name: text("name", 200), category: text("category", 80), condition: text("condition", 40), value: text("value", 20), paid: text("paid", 20), desc: text("desc", 2000), photo, intents };
}
export const isEmptyVaultDraft = (f: { name: string; desc: string; photo: string | null; value: string }) => !f.name.trim() && !f.desc.trim() && !f.photo && !f.value.trim();
/** A listing draft is worth keeping once it has a name, a description, a photo or a price. */
export const isEmptyListingDraft = (f: { title: string; desc: string; photos: readonly string[]; buyNowPrice: string; auctionStart: string }) =>
  !f.title.trim() && !f.desc.trim() && f.photos.length === 0 && !f.buyNowPrice.trim() && !f.auctionStart.trim();
/** Nothing typed and nothing chosen: not worth keeping. */
export const isEmptyPostDraft = (caption: string, files: readonly unknown[]) => !caption.trim() && files.length === 0;

export function createComposerDraftStore(backend: ComposerDraftBackend | null, now: () => number = Date.now, changed: () => void = () => {}) {
  return {
    available: !!backend,
    async get(userId: string, kind: ComposerDraftKind): Promise<ComposerDraft | null> {
      if (!backend || !userId) return null;
      const d = await backend.get(composerDraftKey(userId, kind));
      return d && d.userId === userId && d.kind === kind ? d : null;
    },
    /** This member's drafts, most recently saved first. */
    async list(userId: string): Promise<ComposerDraft[]> {
      if (!backend || !userId) return [];
      return (await backend.all()).filter((d) => d.userId === userId).sort((a, b) => b.updatedAt - a.updatedAt);
    },
    /** Saving again replaces the draft, so there is one per composer however often it is saved. */
    async save(userId: string, kind: ComposerDraftKind, fields: Record<string, unknown>, files: ComposerDraftFile[]): Promise<ComposerDraft> {
      if (!backend) throw new Error("This browser can't keep drafts. Keep this page open until you post.");
      if (!userId) throw new Error("Sign in to keep a draft.");
      const draft: ComposerDraft = { key: composerDraftKey(userId, kind), userId, kind, updatedAt: now(), fields, files };
      await backend.put(draft); changed();
      return draft;
    },
    async remove(userId: string, kind: ComposerDraftKind): Promise<boolean> {
      if (!backend || !userId) return false;
      const key = composerDraftKey(userId, kind);
      if (!(await backend.get(key))) return false;
      await backend.delete(key); changed();
      return true;
    },
  };
}
export type ComposerDraftStore = ReturnType<typeof createComposerDraftStore>;

export function memoryComposerDraftBackend(): ComposerDraftBackend {
  const rows = new Map<string, ComposerDraft>();
  return { async get(k) { return rows.get(k) ?? null; }, async all() { return [...rows.values()]; }, async put(d) { rows.set(d.key, d); }, async delete(k) { rows.delete(k); } };
}

const DB = "pullbid-composer-drafts", STORE = "drafts";
/** Null where the browser has no IndexedDB. */
export function browserComposerDraftBackend(): ComposerDraftBackend | null {
  if (typeof indexedDB === "undefined") return null;
  let db: Promise<IDBDatabase> | null = null;
  const open = () => (db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "key" }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Storage unavailable"));
    req.onblocked = () => reject(new Error("Storage unavailable"));
  }).catch((e) => { db = null; throw e; }));
  const ask = <T,>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error ?? new Error("Storage unavailable")); });
  const done = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Storage unavailable"));
    tx.onabort = () => reject(tx.error?.name === "QuotaExceededError" ? new Error("This device is out of space for drafts. Free some space and try again.") : tx.error ?? new Error("Storage unavailable"));
  });
  return {
    async get(key) { const d = await open(); return (await ask(d.transaction(STORE).objectStore(STORE).get(key) as IDBRequest<ComposerDraft | undefined>)) ?? null; },
    async all() { const d = await open(); return (await ask(d.transaction(STORE).objectStore(STORE).getAll() as IDBRequest<ComposerDraft[]>)) ?? []; },
    async put(draft) { const d = await open(); const tx = d.transaction(STORE, "readwrite"); tx.objectStore(STORE).put(draft); await done(tx); },
    async delete(key) { const d = await open(); const tx = d.transaction(STORE, "readwrite"); tx.objectStore(STORE).delete(key); await done(tx); },
  };
}

/** The app's one store. Other parts of the app hear about changes through the window event. */
export const composerDrafts = createComposerDraftStore(browserComposerDraftBackend(), Date.now, () => { if (typeof window !== "undefined") window.dispatchEvent(new Event(COMPOSER_DRAFTS_CHANGED)); });
