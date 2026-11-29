type ChatClient = { rpc: (name: "is_stream_staff", args: { _stream_id: string; _user: string }) => PromiseLike<{ data: unknown; error: unknown }> };

/** Every payload read (including realtime hints) rechecks the caller's current grant. */
export async function readAuthorizedModChat(db: ChatClient & { from: (table: "stream_mod_messages") => any }, streamId: string, userId: string) {
  const allowed = await db.rpc("is_stream_staff", { _stream_id: streamId, _user: userId });
  if (allowed.error || allowed.data !== true) return null;
  const result = await db.from("stream_mod_messages").select("*").eq("stream_id", streamId).order("created_at", { ascending: false }).limit(200);
  if (result.error) return null;
  const fresh = await db.rpc("is_stream_staff", { _stream_id: streamId, _user: userId });
  return !fresh.error && fresh.data === true ? [...(result.data ?? [])].reverse() : null;
}

/** Prevent an older authorized response from restoring content after revocation/account changes. */
export function latestChatRequest() {
  let version = 0;
  return { begin: () => ++version, current: (request: number) => request === version, cancel: () => { version++; } };
}