import { supabase } from "@/integrations/supabase/client";
import { isMutualFollow, requestAnswered, requestState, showsInChats } from "@/lib/messaging";

export type InboxThread = { uid: string; msg: any; profile: any; unread: number; muted: boolean; pending: boolean };
export type Inbox = { threads: InboxThread[]; requests: any[]; unread: number };

/** Which of these members follow the member back and are followed by them. */
export async function fetchMutualFollowIds(me: string, ids: string[]): Promise<Set<string>> {
  const others = [...new Set(ids.filter((id) => id && id !== me))];
  if (!others.length) return new Set();
  const list = others.join(",");
  const { data } = await supabase.from("follows").select("follower_id, followee_id")
    .or(`and(follower_id.eq.${me},followee_id.in.(${list})),and(followee_id.eq.${me},follower_id.in.(${list}))`);
  const rows = data ?? [];
  return new Set(others.filter((id) => isMutualFollow(rows, me, id)));
}

/** One source for the Messages page, the header button and the side bubble. */
export async function loadInbox(me: string): Promise<Inbox> {
  // These three reads do not depend on each other, so they start together.
  const messagesRead = supabase.from("direct_messages").select("*").or(`sender_id.eq.${me},recipient_id.eq.${me}`).order("created_at", { ascending: false });
  const settingsRead = (supabase as any).from("dm_conversation_settings").select("other_id, muted, last_read_at").eq("user_id", me);
  const [{ data: reqData }, { data }, { data: mine }] = await Promise.all([
    supabase.from("message_requests").select("*").or(`sender_id.eq.${me},recipient_id.eq.${me}`), messagesRead, settingsRead,
  ]);
  const reqRows = (reqData ?? []) as any[];
  const pending = reqRows.filter((r) => r.status === "pending");
  const mutual = await fetchMutualFollowIds(me, pending.map((r) => (r.sender_id === me ? r.recipient_id : r.sender_id)));
  // A conversation already under way needs no request either (see requestAnswered).
  for (const r of pending) if (requestAnswered(r, (data ?? []) as any[])) mutual.add(r.sender_id === me ? r.recipient_id : r.sender_id);

  // Members who follow each other, or already talk, need no request: accept the ones waiting for this member.
  const requests: any[] = [];
  for (const r of pending) {
    if (r.sender_id === me) continue;
    if (!requestState(r, me, mutual.has(r.sender_id)).acceptNow) { requests.push(r); continue; }
    const { error } = await (supabase.rpc as any)("accept_message_request", { _request: r.id });
    if (error) requests.push(r); else r.status = "accepted";
  }
  requests.sort((a, b) => String(b.last_request_at).localeCompare(String(a.last_request_at)));

  // Every pair that has a request on record, whatever its state.
  const requestPairs = new Set(reqRows.map((r) => [r.sender_id, r.recipient_id].sort().join("-")));
  const acceptedPairs = new Set(reqRows.filter((r) => r.status === "accepted").map((r) => [r.sender_id, r.recipient_id].sort().join("-")));
  // Requests this member sent that are still waiting: their own conversation stays listed in Chats.
  const waiting = new Map<string, any>(reqRows.filter((r) => r.status === "pending" && r.sender_id === me).map((r) => [r.recipient_id as string, r]));

  // Mark everything that reached this device as delivered; per-conversation mute and unread markers are the member's own.
  (supabase.rpc as any)("dm_mark_delivered").then(() => {});
  const settingsBy = new Map<string, any>(((mine as any[]) || []).map((r) => [r.other_id, r]));
  const map = new Map<string, any>();
  const unread = new Map<string, number>();
  for (const m of (data || []) as any[]) {
    const other = m.sender_id === me ? m.recipient_id : m.sender_id;
    const key = [m.sender_id, m.recipient_id].sort().join("-");
    // Buyer/seller conversations about an order need no request.
    if (!showsInChats({ accepted: acceptedPairs.has(key), aboutOrder: m.context_type === "order", iSentPendingRequest: waiting.has(other), noRequestOnRecord: !requestPairs.has(key) })) continue;
    if (!waiting.has(other)) acceptedPairs.add(key);
    if (!map.has(other)) map.set(other, m);
    const lastRead = settingsBy.get(other)?.last_read_at;
    if (m.recipient_id === me && !m.read && !m.deleted_at && (!lastRead || m.created_at > lastRead)) unread.set(other, (unread.get(other) || 0) + 1);
  }
  // An accepted conversation always stays in Chats, even before anyone writes in it.
  for (const r of reqRows) {
    if (r.status !== "accepted") continue;
    const other = r.sender_id === me ? r.recipient_id : r.sender_id;
    if (!map.has(other)) map.set(other, { sender_id: r.sender_id, recipient_id: r.recipient_id, content: r.request_message || "Say hello", created_at: r.last_request_at ?? r.created_at });
  }
  // A request sent from Compose with no message yet still shows, so it is never lost.
  for (const [rid, r] of waiting) if (!map.has(rid)) map.set(rid, { sender_id: me, recipient_id: rid, content: r.request_message || (mutual.has(rid) ? "Say hello" : "Message request sent"), created_at: r.last_request_at });
  const otherIds = [...map.entries()].sort((a, b) => String(b[1].created_at).localeCompare(String(a[1].created_at))).map(([id]) => id);
  let threads: InboxThread[] = [];
  if (otherIds.length) {
    const { data: profs } = await (supabase.rpc as any)("public_profiles_by_ids", { _ids: otherIds });
    const byId = Object.fromEntries(((profs || []) as any[]).map((p) => [p.id, p]));
    threads = otherIds.map((uid) => ({ uid, msg: map.get(uid), profile: byId[uid], unread: unread.get(uid) || 0, muted: !!settingsBy.get(uid)?.muted, pending: waiting.has(uid) && !mutual.has(uid) }));
  }
  return { threads, requests, unread: threads.reduce((n, t) => n + (t.muted ? 0 : t.unread), 0) };
}
