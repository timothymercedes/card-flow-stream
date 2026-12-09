import { useEffect, useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import { startAccountSync, type AccountSyncStatus } from "@/lib/accountSyncEngine";

/** "on": the account holds the member's copy; "off": account saving is not switched on, the device copy is used. */
let status: AccountSyncStatus = "checking";
const listeners = new Set<() => void>();
function setStatus(next: AccountSyncStatus) { if (status !== next) { status = next; listeners.forEach((l) => l()); } }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useAccountSyncStatus = () => useSyncExternalStore(subscribe, () => status, () => "checking" as const);
let retryCurrent: (() => Promise<void>) | null = null;
export const retryAccountSync = () => retryCurrent?.() ?? Promise.resolve();

const REFRESH_MS = 30_000;

/**
 * Mirrors the member's device stores (Home layout, navigation and pins, private collections, recent searches,
 * viewing history) to their account, and brings changes from their other devices in when the page is shown
 * again. Mounted once per page by AppShell.
 */
export function useAccountSync(userId: string | undefined) {
  useEffect(() => {
    if (!userId) { setStatus("checking"); return; }
    setStatus('checking');
    const sync = startAccountSync({ client: supabase, userId, storage: localStorage, events: window, onStatus: setStatus });
    const retry = () => sync.refresh(); retryCurrent = retry;
    let last = Date.now();
    const onVisible = () => { if (document.visibilityState === "visible" && Date.now() - last > REFRESH_MS) { last = Date.now(); void sync.refresh(); } };
    document.addEventListener("visibilitychange", onVisible);
    return () => { sync.stop(); if (retryCurrent === retry) retryCurrent = null; document.removeEventListener("visibilitychange", onVisible); };
  }, [userId]);
}
