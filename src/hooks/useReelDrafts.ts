import { useCallback, useEffect, useRef, useState } from "react";
import { REEL_DRAFTS_CHANGED, isEmptyReelDraft, newReelDraft, reelDrafts, type ReelDraftRecord } from "@/lib/reelDrafts";

export type ReelSaveState = { status: "idle" | "saving" | "saved" | "failed"; at: number | null; error: string | null };
const CURRENT = (userId: string) => `pb-reel-draft:${userId}`;
const remember = (userId: string, id: string | null) => { try { if (id) localStorage.setItem(CURRENT(userId), id); else localStorage.removeItem(CURRENT(userId)); } catch { /* private mode */ } };
const remembered = (userId: string) => { try { return localStorage.getItem(CURRENT(userId)); } catch { return null; } };

/**
 * The Reel being made and the member's saved drafts. Every change is saved on this device by itself:
 * typing after a short pause, everything else at once, and again when the page is hidden or closed.
 * A failed save keeps the work on screen, says so, and is tried again; it is never dropped quietly.
 */
export function useReelDrafts(userId: string | null) {
  const [draft, setDraft] = useState<ReelDraftRecord | null>(null);
  const [drafts, setDrafts] = useState<ReelDraftRecord[]>([]);
  const [save, setSave] = useState<ReelSaveState>({ status: "idle", at: null, error: null });
  const current = useRef<ReelDraftRecord | null>(null);
  const dirty = useRef(false), timer = useRef<ReturnType<typeof setTimeout> | null>(null), chain = useRef<Promise<void>>(Promise.resolve());

  const refresh = useCallback(async () => { if (userId) setDrafts(await reelDrafts.list(userId).catch(() => [])); }, [userId]);
  const flush = useCallback((): Promise<void> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    chain.current = chain.current.then(async () => {
      const d = current.current;
      if (!userId || !d || !dirty.current) return;
      if (isEmptyReelDraft(d)) { dirty.current = false; await reelDrafts.remove(userId, d.id).catch(() => false); setSave({ status: "idle", at: null, error: null }); return; }
      dirty.current = false; setSave((s) => ({ ...s, status: "saving", error: null }));
      try {
        const saved = await reelDrafts.save(userId, d);
        remember(userId, saved.id);
        setSave({ status: dirty.current ? "saving" : "saved", at: saved.updatedAt, error: null });
      } catch (e) {
        dirty.current = true;
        setSave((s) => ({ status: "failed", at: s.at, error: e instanceof Error && e.message ? e.message : "This draft could not be saved on this device." }));
      }
    });
    return chain.current;
  }, [userId]);

  const show = useCallback((next: ReelDraftRecord, saved: boolean) => {
    current.current = next; dirty.current = false; setDraft(next);
    setSave(saved ? { status: "saved", at: next.updatedAt, error: null } : { status: "idle", at: null, error: null });
  }, []);

  // Opening the screen brings back the draft that was being worked on, or else the most recently saved one.
  useEffect(() => {
    let live = true;
    current.current = null; setDraft(null); setDrafts([]);
    if (!userId) return;
    void reelDrafts.list(userId).catch(() => [] as ReelDraftRecord[]).then((list) => {
      if (!live) return;
      setDrafts(list);
      const want = remembered(userId), found = list.find((d) => d.id === want) ?? list[0];
      if (found) show(found, true); else show(newReelDraft(userId, crypto.randomUUID(), Date.now()), false);
    });
    return () => { live = false; };
  }, [userId, show]);

  useEffect(() => {
    const changed = () => void refresh();
    const hidden = () => { if (document.visibilityState === "hidden") void flush(); };
    const leaving = (e: BeforeUnloadEvent) => { if (dirty.current) { void flush(); e.preventDefault(); } };
    window.addEventListener(REEL_DRAFTS_CHANGED, changed); window.addEventListener("pagehide", hidden); window.addEventListener("beforeunload", leaving);
    document.addEventListener("visibilitychange", hidden);
    // A save that failed is tried again by itself.
    const again = setInterval(() => { if (dirty.current && !timer.current) void flush(); }, 8000);
    return () => { window.removeEventListener(REEL_DRAFTS_CHANGED, changed); window.removeEventListener("pagehide", hidden); window.removeEventListener("beforeunload", leaving); document.removeEventListener("visibilitychange", hidden); clearInterval(again); void flush(); };
  }, [flush, refresh]);

  /** `typing` waits for a short pause before saving; everything else saves at once. */
  const set = useCallback((patch: Partial<ReelDraftRecord>, typing = false) => {
    const d = current.current; if (!d) return;
    const next = { ...d, ...patch, id: d.id, userId: d.userId };
    current.current = next; dirty.current = true; setDraft(next);
    setSave((s) => ({ ...s, status: "saving", error: null }));
    if (timer.current) clearTimeout(timer.current);
    if (typing) timer.current = setTimeout(() => { timer.current = null; void flush(); }, 600); else void flush();
  }, [flush]);

  const startNew = useCallback(async () => {
    if (!userId) return;
    await flush(); remember(userId, null);
    show(newReelDraft(userId, crypto.randomUUID(), Date.now()), false);
  }, [userId, flush, show]);
  const open = useCallback(async (id: string) => {
    if (!userId) return false;
    await flush();
    const found = await reelDrafts.get(userId, id).catch(() => null);
    if (!found) return false;
    remember(userId, id); show(found, true);
    return true;
  }, [userId, flush, show]);
  const remove = useCallback(async (id: string) => {
    if (!userId) return;
    if (current.current?.id === id) { if (timer.current) { clearTimeout(timer.current); timer.current = null; } dirty.current = false; }
    await chain.current.catch(() => {});
    await reelDrafts.remove(userId, id);
    if (current.current?.id === id) { remember(userId, null); show(newReelDraft(userId, crypto.randomUUID(), Date.now()), false); }
  }, [userId, show]);

  return { draft, drafts, save, set, flush, startNew, open, remove, available: reelDrafts.available };
}
