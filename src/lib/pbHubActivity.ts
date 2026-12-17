// PB Store products reach the Community Feed as automatic "merchandise" posts. These helpers only decide how
// such a post is labelled; the database decides whether it exists and who may see it.
const GENERIC = "New public merchandise: ";

/** Listing ids behind the automatic merchandise posts in a list, so their division can be looked up once. */
export function merchandiseSourceIds(posts: readonly { activity_kind?: string | null; activity_source_id?: string | null }[]): string[] {
  const ids = new Set<string>();
  for (const p of posts) if (p.activity_kind === "merchandise" && p.activity_source_id) ids.add(p.activity_source_id);
  return [...ids].sort();
}

/** The sentence shown for a PB Store product post; other captions are returned unchanged. */
export function pbHubCaption(caption: string): string {
  return caption.startsWith(GENERIC) ? `New in PB Store: ${caption.slice(GENERIC.length)}` : caption;
}
