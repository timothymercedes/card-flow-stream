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

/** Pending requests belong to the account, including requests sent before going live. */
export async function loadMyPendingKoRequests(memberId: string): Promise<Set<string>> {
  const { data, error } = await supabase.from("ko_requests").select("to_stream_id").eq("from_seller_id", memberId).eq("status", "pending").limit(200);
  if (error) throw error;
  return new Set((data ?? []).map((r) => r.to_stream_id));
}

/** Caller identity and destination eligibility are derived by the protected database function. */
export async function sendKoRequest(input: {
  fromSellerId: string; toStreamId: string;
  fromStreamId?: string | null; fromUsername?: string; fromAvatarUrl?: string | null; toSellerId?: string;
}): Promise<{ ok: true; already: boolean } | { ok: false; message: string }> {
  try {
    const pending = await loadMyPendingKoRequests(input.fromSellerId);
    const { error } = await (supabase.rpc as any)("request_member_ko", { _target: input.toStreamId });
    if (!error) return { ok: true, already: pending.has(input.toStreamId) };
    return { ok: false, message: error.code === "PGRST202"
      ? "All-member KickOut requests await the approved database update. No request was sent."
      : error.message ?? "The request could not be sent. Please try again." };
  } catch {
    return { ok: false, message: "The request could not be sent. Please try again." };
  }
}

export async function answerKoRequest(requestId: string, accept: boolean): Promise<{ from_stream_id: string | null }> {
  const { data, error } = await (supabase.rpc as any)("answer_member_ko", { _request: requestId, _accept: accept });
  if (error) throw new Error(error.code === "PGRST202" ? "All-member KickOut requests await the approved database update." : error.message);
  return data;
}

export type KoPerson = { id: string; username: string | null; avatar_url: string | null };
/** Database-side search preserves blocks, deactivation and tester visibility. */
export async function searchKoPeople(query: string): Promise<KoPerson[]> {
  const q = query.trim().replace(/^@+/, "");
  if (q.length < 2) return [];
  const { data, error } = await supabase.rpc("search_users", { _query: q, _limit: 12 });
  if (error) throw error;
  return data ?? [];
}
export async function loadKoFollowedPeople(ids: ReadonlySet<string>): Promise<KoPerson[]> {
  const selected = [...ids].sort().slice(0, 24);
  if (!selected.length) return [];
  const { data, error } = await (supabase.rpc as any)("ko_recipient_people", { _ids: selected });
  if (error) throw error;
  return data ?? [];
}
