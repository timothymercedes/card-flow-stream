import { useCallback, useEffect, useState } from "react";
import { EMPTY_HISTORY, activityKey, addViewed, normalizeHistory, type ActivityHistory, type ViewedEntry } from "@/lib/activityHistory";

const CHANGED = "pb:activity-history-changed";
function read(userId: string): ActivityHistory {
  try { return normalizeHistory(JSON.parse(localStorage.getItem(activityKey(userId)) ?? "null")); } catch { return EMPTY_HISTORY; }
}
function write(userId: string, next: ActivityHistory) {
  try { localStorage.setItem(activityKey(userId), JSON.stringify(next)); window.dispatchEvent(new Event(CHANGED)); } catch { /* history is optional */ }
}

/** Records one view for the signed-in member on this device; does nothing for visitors or with history switched off. */
export function recordViewed(userId: string | null | undefined, entry: Omit<ViewedEntry, "at">) {
  if (!userId || typeof window === "undefined") return;
  const now = read(userId); const next = addViewed(now, entry);
  if (next !== now) write(userId, next);
}

export function useActivityHistory(userId: string | null | undefined) {
  const [history, setHistory] = useState<ActivityHistory>(EMPTY_HISTORY);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!userId) { setHistory(EMPTY_HISTORY); setReady(false); return; }
    const load = () => { setHistory(read(userId)); setReady(true); };
    load();
    window.addEventListener(CHANGED, load); window.addEventListener("storage", load);
    return () => { window.removeEventListener(CHANGED, load); window.removeEventListener("storage", load); };
  }, [userId]);
  const save = useCallback((next: ActivityHistory) => { if (!userId) return; setHistory(next); write(userId, next); }, [userId]);
  return { history, ready, save };
}
