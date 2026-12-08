import { useCallback, useEffect, useState } from "react";
import { accountLayoutSyncOn, readAccountNavLayout, saveAccountNavLayout } from "@/lib/accountLayout";
import { DEFAULT_NAV_LAYOUT, navLayoutStorageKey, normalizeNavLayout, type NavLayout } from "@/lib/navLayout";

const CHANGED = "pb:nav-layout-changed";

/**
 * The member's phone shortcuts and Pinned Favorites. Kept on this device (temporary); once the owner approves the
 * account layout table and the sync setting is on, the account copy is the source of truth.
 */
export function useNavLayout(userId: string | undefined) {
  const [layout, setLayout] = useState<NavLayout>(DEFAULT_NAV_LAYOUT);
  useEffect(() => {
    if (!userId) { setLayout(DEFAULT_NAV_LAYOUT); return; }
    const read = () => {
      try { setLayout(normalizeNavLayout(JSON.parse(localStorage.getItem(navLayoutStorageKey(userId)) ?? "null"))); }
      catch { setLayout(DEFAULT_NAV_LAYOUT); }
    };
    read();
    window.addEventListener(CHANGED, read);
    let cancelled = false;
    if (accountLayoutSyncOn()) {
      void readAccountNavLayout(userId).then((saved) => {
        if (cancelled || !saved) return;
        setLayout(saved);
        try { localStorage.setItem(navLayoutStorageKey(userId), JSON.stringify(saved)); } catch { /* device copy is optional */ }
      });
    }
    return () => { cancelled = true; window.removeEventListener(CHANGED, read); };
  }, [userId]);
  const save = useCallback((next: NavLayout) => {
    const clean = normalizeNavLayout(next);
    setLayout(clean);
    if (!userId) return;
    try { localStorage.setItem(navLayoutStorageKey(userId), JSON.stringify(clean)); window.dispatchEvent(new Event(CHANGED)); } catch { /* storage unavailable: the change lasts for this visit */ }
    if (accountLayoutSyncOn()) void saveAccountNavLayout(userId, clean);
  }, [userId]);
  return { layout, save };
}
