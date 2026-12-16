import { useCallback, useEffect, useState } from "react";
import { APPEARANCE_CHANGED, APPEARANCE_LAST_KEY, APPEARANCE_PREVIEW, DEFAULT_APPEARANCE, appearanceStorageKey, normalizeAppearance, type SiteAppearance } from "@/lib/siteAppearance";

export function readStoredAppearance(userId: string): SiteAppearance {
  try { return normalizeAppearance(JSON.parse(localStorage.getItem(appearanceStorageKey(userId)) ?? "null")); }
  catch { return DEFAULT_APPEARANCE; }
}

/** Shows a look on this page without saving it; null returns to the saved look. */
export function previewAppearance(look: SiteAppearance | null) {
  window.dispatchEvent(new CustomEvent(APPEARANCE_PREVIEW, { detail: look }));
}

/** The member's saved colours on this device; useAccountSync mirrors them to their account. */
export function useSiteAppearance(userId: string | undefined) {
  const [look, setLook] = useState<SiteAppearance>(DEFAULT_APPEARANCE);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!userId) { setLook(DEFAULT_APPEARANCE); setReady(false); return; }
    const read = () => { setLook(readStoredAppearance(userId)); setReady(true); };
    read();
    window.addEventListener(APPEARANCE_CHANGED, read);
    return () => { window.removeEventListener(APPEARANCE_CHANGED, read); };
  }, [userId]);
  const save = useCallback((next: SiteAppearance): boolean => {
    const clean = normalizeAppearance(next);
    if (!userId) return false;
    try {
      localStorage.setItem(appearanceStorageKey(userId), JSON.stringify(clean));
      localStorage.setItem(APPEARANCE_LAST_KEY, JSON.stringify(clean));
    } catch { return false; }
    setLook(clean);
    window.dispatchEvent(new Event(APPEARANCE_CHANGED));
    return true;
  }, [userId]);
  return { look, save, ready };
}
