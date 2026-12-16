import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { EMPTY_SHORTCUTS, normalizeShortcuts, shortcutsKey, type MgmtShortcuts } from "@/lib/managementShortcuts";

const CHANGED = "pb:mgmt-shortcuts-changed";
/** The staff member's own Quick Access shortcuts, recently visited tools and recent searches, kept on this device. */
export function useMgmtShortcuts() {
  const { user } = useAuth(), id = user?.id;
  const [value, setValue] = useState<MgmtShortcuts>(EMPTY_SHORTCUTS);
  useEffect(() => {
    if (!id) { setValue(EMPTY_SHORTCUTS); return; }
    const read = () => { try { setValue(normalizeShortcuts(JSON.parse(localStorage.getItem(shortcutsKey(id)) ?? "null"))); } catch { setValue(EMPTY_SHORTCUTS); } };
    read();
    window.addEventListener(CHANGED, read); window.addEventListener("storage", read);
    return () => { window.removeEventListener(CHANGED, read); window.removeEventListener("storage", read); };
  }, [id]);
  const update = useCallback((fn: (s: MgmtShortcuts) => MgmtShortcuts) => {
    if (!id) return;
    let current = EMPTY_SHORTCUTS;
    try { current = normalizeShortcuts(JSON.parse(localStorage.getItem(shortcutsKey(id)) ?? "null")); } catch { /* start empty */ }
    const next = normalizeShortcuts(fn(current));
    try { localStorage.setItem(shortcutsKey(id), JSON.stringify(next)); } catch { /* private browsing: kept for this page only */ }
    setValue(next); window.dispatchEvent(new Event(CHANGED));
  }, [id]);
  return [value, update] as const;
}
