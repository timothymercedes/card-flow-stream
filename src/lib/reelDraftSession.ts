/** One session-only draft for one verified viewer; changing accounts discards it. No storage or server writes. */
export function createReelDraftSession<T>() {
  let saved: { viewer: string; value: T } | null = null;
  return {
    read(viewer: string | null): T | null {
      if (!viewer || saved?.viewer !== viewer) { saved = null; return null; }
      return saved.value;
    },
    save(viewer: string, value: T) { saved = { viewer, value }; },
    clear(viewer: string) { if (saved?.viewer === viewer) saved = null; },
  };
}
