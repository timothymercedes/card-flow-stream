import { useCallback, useEffect, useState } from "react";
import { SAVED_COLLECTIONS_CHANGED, savedCollectionsKey } from "@/lib/accountSyncStores";
import { normalizeSavedCollections, type SavedCollection } from "@/lib/savedCenter";

/** Private collections on this device; useAccountSync mirrors them to the member's account when account saving is on. */
export function useSavedCollections(userId: string | null) {
  const [collections, setState] = useState<SavedCollection[]>([]);
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState(false);

  useEffect(() => {
    setReady(false); setState([]); setStorageError(false);
    if (!userId) return;
    const read = () => {
      try { setState(normalizeSavedCollections(JSON.parse(window.localStorage.getItem(savedCollectionsKey(userId)) ?? "[]"))); }
      catch { setStorageError(true); }
      setReady(true);
    };
    read();
    window.addEventListener(SAVED_COLLECTIONS_CHANGED, read);
    return () => window.removeEventListener(SAVED_COLLECTIONS_CHANGED, read);
  }, [userId]);

  const setCollections = useCallback((update: SavedCollection[] | ((current: SavedCollection[]) => SavedCollection[])) => {
    if (!userId) return;
    setState((current) => {
      const next = normalizeSavedCollections(typeof update === "function" ? update(current) : update);
      try {
        window.localStorage.setItem(savedCollectionsKey(userId), JSON.stringify(next));
        setStorageError(false);
        queueMicrotask(() => window.dispatchEvent(new Event(SAVED_COLLECTIONS_CHANGED)));
      } catch { setStorageError(true); }
      return next;
    });
  }, [userId]);

  return { collections, setCollections, ready, storageError };
}
