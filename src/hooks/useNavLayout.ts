import { useCallback, useEffect, useState } from "react";
import { DEFAULT_NAV_LAYOUT, navLayoutStorageKey, normalizeNavLayout, type NavLayout } from "@/lib/navLayout";

const CHANGED = "pb:nav-layout-changed";

/** The member's choice on this device; useAccountSync mirrors it to their account when account saving is on. */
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
    return () => { window.removeEventListener(CHANGED, read); };
  }, [userId]);
  const save = useCallback((next: NavLayout) => {
    const clean = normalizeNavLayout(next);
    setLayout(clean);
    if (!userId) return;
    try { localStorage.setItem(navLayoutStorageKey(userId), JSON.stringify(clean)); window.dispatchEvent(new Event(CHANGED)); } catch { /* storage unavailable: the change lasts for this visit */ }
  }, [userId]);
  return { layout, save };
}
