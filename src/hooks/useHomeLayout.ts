import { useCallback, useEffect, useState } from "react";
import { DEFAULT_HOME_LAYOUT, homeLayoutStorageKey, normalizeHomeLayout, type HomeLayout } from "@/lib/homeLayout";

const CHANGED = "pb:home-layout-changed";

/**
 * The member's homepage layout. Kept on this device for now; saving it to the account so it follows
 * the member across devices needs a database change that waits for owner approval.
 */
export function useHomeLayout(userId: string | undefined) {
  const [layout, setLayout] = useState<HomeLayout>(DEFAULT_HOME_LAYOUT);
  useEffect(() => {
    if (!userId) { setLayout(DEFAULT_HOME_LAYOUT); return; }
    const read = () => {
      try { setLayout(normalizeHomeLayout(JSON.parse(localStorage.getItem(homeLayoutStorageKey(userId)) ?? "null"))); }
      catch { setLayout(DEFAULT_HOME_LAYOUT); }
    };
    read();
    window.addEventListener(CHANGED, read);
    return () => window.removeEventListener(CHANGED, read);
  }, [userId]);
  const save = useCallback((next: HomeLayout) => {
    const clean = normalizeHomeLayout(next);
    setLayout(clean);
    if (!userId) return;
    try { localStorage.setItem(homeLayoutStorageKey(userId), JSON.stringify(clean)); window.dispatchEvent(new Event(CHANGED)); } catch { /* storage unavailable: the change lasts for this visit */ }
  }, [userId]);
  return { layout, save };
}
