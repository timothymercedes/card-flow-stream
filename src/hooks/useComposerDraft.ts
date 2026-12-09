import { useCallback, useEffect, useRef, useState } from "react";
import { composerDrafts, type ComposerDraft, type ComposerDraftFile, type ComposerDraftKind } from "@/lib/composerDrafts";

export type ComposerDraftState = "idle" | "saved" | "failed";
type Snapshot = { fields: Record<string, unknown>; files: ComposerDraftFile[]; empty: boolean };

/**
 * Keeps what a member is writing on this device: saved a moment after each change and again when the page
 * is hidden or closed, brought back when they return, removed once it is posted or emptied. A failed save
 * says so and keeps the work on screen.
 */
export function useComposerDraft(kind: ComposerDraftKind, userId: string | null | undefined, snapshot: Snapshot, restore: (draft: ComposerDraft) => void) {
  const [state, setState] = useState<ComposerDraftState>("idle");
  const [restored, setRestored] = useState(false);
  const ready = useRef(false), latest = useRef(snapshot), timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve()), back = useRef(restore), skip = useRef(false);
  latest.current = snapshot; back.current = restore;

  const flush = useCallback((): Promise<void> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (!userId || !ready.current) return chain.current;
    const s = latest.current;
    chain.current = chain.current.then(async () => {
      try {
        if (s.empty) { await composerDrafts.remove(userId, kind); setState("idle"); }
        else { await composerDrafts.save(userId, kind, s.fields, s.files); setState("saved"); }
      } catch { setState("failed"); }
    });
    return chain.current;
  }, [userId, kind]);

  // Opening the composer brings the saved draft back, once, for this account only.
  useEffect(() => {
    ready.current = false; setState("idle"); setRestored(false);
    if (!userId) return;
    let live = true;
    void composerDrafts.get(userId, kind).catch(() => null).then((draft) => {
      if (!live) return;
      if (draft && latest.current.empty) { skip.current = true; back.current(draft); setRestored(true); setState("saved"); }
      ready.current = true;
    });
    return () => { live = false; };
  }, [userId, kind]);

  const signature = JSON.stringify(snapshot.fields) + "|" + snapshot.files.map((f) => `${f.name}:${f.blob.size}`).join(",");
  useEffect(() => {
    if (!userId || !ready.current) return;
    // The change that came from bringing the draft back is already saved.
    if (skip.current) { skip.current = false; return; }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void flush(); }, 600);
  }, [signature, userId, flush]);

  useEffect(() => {
    const now = () => { if (timer.current) void flush(); };
    const hidden = () => { if (document.visibilityState === "hidden") now(); };
    window.addEventListener("pagehide", now); document.addEventListener("visibilitychange", hidden);
    return () => { window.removeEventListener("pagehide", now); document.removeEventListener("visibilitychange", hidden); now(); };
  }, [flush]);

  /** Call after posting or discarding: the saved copy is removed. */
  const clear = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    setRestored(false); setState("idle");
    if (userId) { chain.current = chain.current.then(() => composerDrafts.remove(userId, kind).then(() => {}, () => {})); await chain.current; }
  }, [userId, kind]);

  return { state, restored, clear, available: composerDrafts.available };
}
