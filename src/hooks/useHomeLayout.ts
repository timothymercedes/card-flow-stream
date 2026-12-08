import { useCallback, useEffect, useState } from "react";
import { accountLayoutSyncOn, readAccountHomeLayout, saveAccountHomeLayout } from "@/lib/accountLayout";
import { DEFAULT_HOME_LAYOUT, homeLayoutStorageKey, normalizeHomeLayout, type HomeLayout } from "@/lib/homeLayout";

const CHANGED = "pb:home-layout-changed";

/**
 * The member's homepage layout. Kept on this device; once the owner approves the account layout table and the
 * sync setting is on, the account copy is the source of truth and the device copy is only the fast first paint.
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
    let cancelled = false;
    if (accountLayoutSyncOn()) {
      void readAccountHomeLayout(userId).then((saved) => {
        if (cancelled || !saved) return;
        setLayout(saved);
        try { localStorage.setItem(homeLayoutStorageKey(userId), JSON.stringify(saved)); } catch { /* device copy is optional */ }
      });
    }
    return () => { cancelled = true; window.removeEventListener(CHANGED, read); };
  }, [userId]);
  const save = useCallback((next: HomeLayout) => {
    const clean = normalizeHomeLayout(next);
    setLayout(clean);
    if (!userId) return;
    try { localStorage.setItem(homeLayoutStorageKey(userId), JSON.stringify(clean)); window.dispatchEvent(new Event(CHANGED)); } catch { /* storage unavailable: the change lasts for this visit */ }
    if (accountLayoutSyncOn()) void saveAccountHomeLayout(userId, clean);
  }, [userId]);
  return { layout, save };
}
