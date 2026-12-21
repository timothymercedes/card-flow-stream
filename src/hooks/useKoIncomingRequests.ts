import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useRealtimeChannel } from "@/lib/realtime";

export type KoIncomingRequest = {
  id: string; from_stream_id: string | null; from_seller_id: string; from_username: string;
  from_avatar_url: string | null; from_viewer_count: number; status: string;
};

/** Pending KickOut requests sent to this show, kept current while the host is on the page. */
export function useKoIncomingRequests(streamId: string | undefined, enabled: boolean) {
  const [requests, setRequests] = useState<KoIncomingRequest[]>([]);
  const reload = useCallback(async () => {
    if (!streamId || !enabled) { setRequests([]); return; }
    const { data } = await supabase.from("ko_requests")
      .select("id, from_stream_id, from_seller_id, from_username, from_avatar_url, from_viewer_count, status")
      .eq("to_stream_id", streamId).eq("status", "pending").order("created_at", { ascending: true }).order("id").limit(20);
    setRequests(data ?? []);
  }, [streamId, enabled]);
  useEffect(() => {
    let active = true;
    setRequests([]);
    const refresh = () => { if (active) void reload(); };
    refresh();
    // Also refresh requester live state: a member can go live after sending a request.
    const timer = setInterval(refresh, 15000);
    return () => { active = false; clearInterval(timer); };
  }, [reload]);
  useRealtimeChannel({ name: `ko-incoming-${streamId ?? "none"}`, enabled: !!streamId && enabled }, (ch) =>
    ch.on("postgres_changes" as never, { event: "*", schema: "public", table: "ko_requests", filter: `to_stream_id=eq.${streamId}` } as never, () => { void reload(); }),
  );
  return { requests, reload };
}
