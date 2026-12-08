import { useEffect, useState } from "react";
import { normalizeSavedCollections, type SavedCollection } from "@/lib/savedCenter";

const storageKey = (userId: string) => `pb.saved-collections.v1.${userId}`;

/** Private collections are an explicit device-only preview until the approved account-sync schema is released. */
export function useSavedCollections(userId: string | null) {
  const [collections, setCollections] = useState<SavedCollection[]>([]);
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState(false);

  useEffect(() => {
    setReady(false);
    setCollections([]);
    setStorageError(false);
    if (!userId) return;
    try {
      const raw = window.localStorage.getItem(storageKey(userId));
      setCollections(raw ? normalizeSavedCollections(JSON.parse(raw)) : []);
    } catch {
      setStorageError(true);
    } finally {
      setReady(true);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId || !ready) return;
    try {
      window.localStorage.setItem(storageKey(userId), JSON.stringify(collections));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [userId, ready, collections]);

  return { collections, setCollections, ready, storageError };
}
