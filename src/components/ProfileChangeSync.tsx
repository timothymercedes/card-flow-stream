import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useRealtimeChannel } from "@/lib/realtime";
import { announceProfileChanged, PROFILE_CHANGED_EVENT } from "@/lib/profileChanged";
import { forgetSellerIdentities } from "@/lib/sellerIdentity";
import { supabase } from "@/integrations/supabase/client";

/** Fired in this tab when another member changed their picture, name or store logo. Pages that keep pictures in their own state may listen and reload. */
export const MEMBER_PICTURE_EVENT = "pb:member-picture-changed";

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
  // Other members' screens: a saved picture, name or store logo is announced to everyone who has the app open, and
  // each of them forgets the remembered copy and reads the remembered picture lists again. The announcement carries only the
  // account id and can only cause a re-read under the reader's own permissions, so it reveals and changes nothing.
  const userId = user?.id ?? null;
  useEffect(() => {
    if (typeof window === "undefined") return;
    let last = 0;
    const channel = supabase.channel("pb-profile-changes", { config: { broadcast: { self: false } } });
    channel.on("broadcast", { event: "changed" }, ({ payload }: { payload?: { userId?: unknown } }) => {
      const now = Date.now();
      if (now - last < 4000) return; // many changes at once still mean one re-read
      last = now;
      forgetSellerIdentities();
      for (const key of PICTURE_QUERIES) void client.invalidateQueries({ queryKey: [key] });
      window.dispatchEvent(new CustomEvent(MEMBER_PICTURE_EVENT, { detail: { userId: typeof payload?.userId === "string" ? payload.userId : null } }));
    }).subscribe();
    const announce = () => { if (userId) void channel.send({ type: "broadcast", event: "changed", payload: { userId } }).catch(() => undefined); };
    window.addEventListener(PROFILE_CHANGED_EVENT, announce);
    return () => { window.removeEventListener(PROFILE_CHANGED_EVENT, announce); void supabase.removeChannel(channel); };
  }, [client, userId]);
  useRealtimeChannel({ name: `profile-sync-${user?.id ?? "anon"}`, enabled: !!user }, (ch) => ch
    .on("postgres_changes" as never, { event: "UPDATE", schema: "public", table: "profiles", filter: `id=eq.${user?.id ?? ""}` } as never, (payload: { new?: { avatar_url?: string | null; store_logo_url?: string | null; username?: string | null } }) => {
      const next = payload.new;
      if (!next || shown.current === null) return;
      // Only a real picture, logo or name change is announced; balance and activity updates on the row are ignored.
      if (`${next.avatar_url ?? ""}|${next.store_logo_url ?? ""}|${next.username ?? ""}` !== shown.current) announceProfileChanged();
    }));
  return null;
}
