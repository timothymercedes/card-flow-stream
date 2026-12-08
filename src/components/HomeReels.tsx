import { useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Clapperboard, Play } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { loadReelPosts } from "@/lib/feedProfilePosts.functions";
import { reelsFromPosts } from "@/lib/reels";
import { HomeNote } from "@/components/HomeSection";
import { TimeAgo } from "@/components/PageKit";

/**
 * Homepage Reels: compact cards for the newest Reels this viewer is allowed to see (the same list the
 * Reels page uses). No video is downloaded here; a card opens the Reels page.
 */
export function HomeReels({ limit = 6, onEmpty }: { limit?: number; onEmpty?: (empty: boolean) => void }) {
  const { user, loading } = useAuth();
  const load = useServerFn(loadReelPosts);
  const query = useQuery({ queryKey: ["home-reels", user?.id ?? "guest"], enabled: !loading, staleTime: 60_000, queryFn: () => load({ data: { before: null } }) });
  const reels = reelsFromPosts(query.data?.posts ?? []).slice(0, limit);
  const none = query.isSuccess && reels.length === 0;
  useEffect(() => { if (query.isSuccess) onEmpty?.(none); }, [query.isSuccess, none, onEmpty]);
  if (query.isError) return <HomeNote role="alert" tone="error">Reels couldn’t load.</HomeNote>;
  if (!query.isSuccess) return <HomeNote icon={Clapperboard} role="status">Loading Reels…</HomeNote>;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="home-reels">
      {reels.map((r) => (
        <Link key={r.id} to="/reels" className="home-card group flex aspect-[9/14] min-w-0 flex-col justify-between overflow-hidden bg-linear-to-b from-highlight/20 via-card to-card p-3">
          <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center self-end rounded-full bg-background/70 text-highlight ring-1 ring-highlight/40"><Play className="h-4 w-4 fill-current" /></span>
          <div className="min-w-0">
            <p className="line-clamp-3 text-sm font-semibold leading-snug">{r.caption || "Watch this Reel"}</p>
            <p className="mt-1 truncate text-xs font-semibold text-primary">@{r.username}</p>
            <TimeAgo iso={r.createdAt} />
          </div>
        </Link>
      ))}
    </div>
  );
}
