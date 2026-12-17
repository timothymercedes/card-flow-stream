import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { merchandiseSourceIds } from "@/lib/pbHubActivity";

const NONE: ReadonlySet<string> = new Set();

/**
 * Which automatic merchandise posts are PB Store products, so the feed can mark them as official store news.
 * A failed read simply leaves the posts with their ordinary label; it never hides a post.
 */
export function usePbHubPosts(posts: readonly { activity_kind?: string | null; activity_source_id?: string | null }[]): ReadonlySet<string> {
  const ids = merchandiseSourceIds(posts);
  const query = useQuery({
    queryKey: ["pb-hub-posts", ids.join(",")], enabled: ids.length > 0, staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("listings").select("id").in("id", ids).eq("channel", "pb_store");
      if (error) throw new Error("PB Store labels are unavailable.");
      return new Set((data ?? []).map((row) => String((row as { id: string }).id)));
    },
  });
  return query.data ?? NONE;
}
