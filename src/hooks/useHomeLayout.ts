import { useCallback, useEffect, useState } from "react";
import { DEFAULT_HOME_LAYOUT, homeLayoutStorageKey, normalizeHomeLayout, type HomeLayout } from "@/lib/homeLayout";

const CHANGED = "pb:home-layout-changed";

/** The member's choice on this device; useAccountSync mirrors it to their account when account saving is on. */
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
    return () => { window.removeEventListener(CHANGED, read); };
  }, [userId]);
  const save = useCallback((next: HomeLayout) => {
    const clean = normalizeHomeLayout(next);
    setLayout(clean);
    if (!userId) return;
    try { localStorage.setItem(homeLayoutStorageKey(userId), JSON.stringify(clean)); window.dispatchEvent(new Event(CHANGED)); } catch { /* storage unavailable: the change lasts for this visit */ }
  }, [userId]);
  return { layout, save };
}
