import { supabase } from "@/integrations/supabase/client";
import type { KoLiveHost } from "@/lib/koRules";

/** Every show that is live right now, with the host's public name, picture and current viewers. */
export async function loadKoLiveHosts(): Promise<KoLiveHost[]> {
  const { data: streams, error } = await supabase
    .from("live_streams")
    .select("id, seller_id, title, category, is_private, ko_accepts_requests")
    .eq("status", "live").order("started_at", { ascending: false }).order("id").limit(60);
  if (error) throw error;
  const rows = streams ?? [];
  if (rows.length === 0) return [];
  const [people, counts] = await Promise.all([
    supabase.rpc("public_profiles_by_ids", { _ids: [...new Set(rows.map((r) => r.seller_id))] }),
    supabase.rpc("live_stream_viewer_counts", { _stream_ids: rows.map((r) => r.id) }),
  ]);
  if (people.error) throw people.error;
  const names = new Map((people.data ?? []).map((p) => [p.id, p]));
  const viewers = new Map((counts.data ?? []).map((c) => [c.stream_id, c.viewers]));
  return rows.map((r) => ({
    stream_id: r.id, seller_id: r.seller_id, title: r.title, category: r.category,
    username: names.get(r.seller_id)?.username ?? "", avatar_url: names.get(r.seller_id)?.avatar_url ?? null,
    viewers: viewers.get(r.id) ?? 0, accepts_requests: r.ko_accepts_requests === true, is_private: r.is_private === true,
  }));
}

export async function loadFollowedSellerIds(userId: string): Promise<Set<string>> {
  const { data } = await supabase.from("follows").select("followee_id").eq("follower_id", userId).limit(1000);
  return new Set((data ?? []).map((r) => r.followee_id));
}

/** Shows this host has already asked and not yet been answered by. */
export async function loadMyPendingKoRequests(fromStreamId: string): Promise<Set<string>> {
  const { data } = await supabase.from("ko_requests").select("to_stream_id").eq("from_stream_id", fromStreamId).eq("status", "pending").limit(200);
  return new Set((data ?? []).map((r) => r.to_stream_id));
}

/** Asks a live host for their viewers. The database checks that the sender is live and the receiver accepts requests. */
export async function sendKoRequest(input: {
  fromStreamId: string; fromSellerId: string; fromUsername: string; fromAvatarUrl: string | null; toStreamId: string; toSellerId: string;
}): Promise<{ ok: true; already: boolean } | { ok: false; message: string }> {
  const pending = await supabase.from("ko_requests").select("id").eq("from_stream_id", input.fromStreamId)
    .eq("to_stream_id", input.toStreamId).eq("status", "pending").limit(1);
  if (pending.error) return { ok: false, message: "The request could not be sent. Please try again." };
  if ((pending.data ?? []).length > 0) return { ok: true, already: true };
  const counts = await supabase.rpc("live_stream_viewer_counts", { _stream_ids: [input.fromStreamId] });
  const { error } = await supabase.from("ko_requests").insert({
    from_stream_id: input.fromStreamId, from_seller_id: input.fromSellerId, from_username: input.fromUsername,
    from_avatar_url: input.fromAvatarUrl, from_viewer_count: counts.data?.[0]?.viewers ?? 0,
    to_stream_id: input.toStreamId, to_seller_id: input.toSellerId,
  });
  if (!error) return { ok: true, already: false };
  return { ok: false, message: error.code === "42501"
    ? "That host is not taking KickOut requests right now, or your show is not live."
    : "The request could not be sent. Please try again." };
}
