import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { listingAvailability } from "@/lib/listingAvailability";
import { merchandiseSourceIds } from "@/lib/pbHubActivity";

const NONE: ReadonlySet<string> = new Set();
const EMPTY_META = { hub: NONE, sold: NONE } as const;

/**
 * Reads PB Store and Sold status for automatic merchandise posts in one query.
 * A failed read simply leaves the posts with their ordinary label; it never hides a post.
 */
export function useMerchandisePostMeta(posts: readonly { activity_kind?: string | null; activity_source_id?: string | null }[]): { hub: ReadonlySet<string>; sold: ReadonlySet<string> } {
  const ids = merchandiseSourceIds(posts);
  const query = useQuery({
    queryKey: ["merchandise-post-meta", ids.join(",")], enabled: ids.length > 0, staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("listings").select("id, channel, quantity, sold_count, closed_at, closed_by, auction_status, visibility, expires_at").in("id", ids);
      if (error) throw new Error("PB Store labels are unavailable.");
      const hub = new Set<string>();
      const sold = new Set<string>();
      for (const row of data ?? []) {
        const r = row as { id: string; channel?: string | null; quantity?: number | null; sold_count?: number | null; closed_at?: string | null; closed_by?: string | null; auction_status?: string | null; visibility?: string | null; expires_at?: string | null };
        if (r.channel === "pb_store") hub.add(String(r.id));
        if (listingAvailability(r) === "sold") sold.add(String(r.id));
      }
      return { hub, sold };
    },
  });
  return query.data ?? EMPTY_META;
}

export function usePbHubPosts(posts: readonly { activity_kind?: string | null; activity_source_id?: string | null }[]): ReadonlySet<string> {
  return useMerchandisePostMeta(posts).hub;
}
