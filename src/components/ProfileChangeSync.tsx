import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useRealtimeChannel } from "@/lib/realtime";
import { announceProfileChanged, PROFILE_CHANGED_EVENT } from "@/lib/profileChanged";

// Lists that show member pictures and are remembered for a while; a picture change makes them read again.
const PICTURE_QUERIES = ["feed-author-picture", "smart-search-people", "search-people", "trending-market"];

/**
 * Keeps a changed profile picture, name or store logo in step everywhere: remembered lists are re-read when the
 * change is announced, and a change saved on another device arrives through the account's own live profile row.
 * Mounted once, inside the app root.
 */
export function ProfileChangeSync() {
  const { user, profile } = useAuth();
  const client = useQueryClient();
  const shown = useRef<string | null>(null);
  shown.current = profile ? `${profile.avatar_url ?? ""}|${(profile as { store_logo_url?: string | null }).store_logo_url ?? ""}|${profile.username ?? ""}` : null;
  useEffect(() => {
    const refresh = () => { for (const key of PICTURE_QUERIES) void client.invalidateQueries({ queryKey: [key] }); };
    window.addEventListener(PROFILE_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(PROFILE_CHANGED_EVENT, refresh);
  }, [client]);
  useRealtimeChannel({ name: `profile-sync-${user?.id ?? "anon"}`, enabled: !!user }, (ch) => ch
    .on("postgres_changes" as never, { event: "UPDATE", schema: "public", table: "profiles", filter: `id=eq.${user?.id ?? ""}` } as never, (payload: { new?: { avatar_url?: string | null; store_logo_url?: string | null; username?: string | null } }) => {
      const next = payload.new;
      if (!next || shown.current === null) return;
      // Only a real picture, logo or name change is announced; balance and activity updates on the row are ignored.
      if (`${next.avatar_url ?? ""}|${next.store_logo_url ?? ""}|${next.username ?? ""}` !== shown.current) announceProfileChanged();
    }));
  return null;
}
