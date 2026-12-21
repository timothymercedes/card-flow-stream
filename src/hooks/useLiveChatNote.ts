import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useRealtimeChannel } from "@/lib/realtime";
import { validLiveNote, type LiveChatNote } from "@/lib/liveNoteRules";

export function useLiveChatNote(streamId: string, viewerId: string | undefined) {
  const [snapshot, setSnapshot] = useState<{ note: LiveChatNote | null; serverNow: string; receivedAt: number; streamId: string; viewerId: string | undefined } | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const current = useRef({ streamId, viewerId, version: 0 });
  if (current.current.streamId !== streamId || current.current.viewerId !== viewerId) current.current = { streamId, viewerId, version: current.current.version + 1 };
  const refresh = useCallback(async () => {
    const version = ++current.current.version;
    const { data, error } = await (supabase.rpc as any)("read_live_chat_note", { _stream: streamId });
    if (version !== current.current.version) return;
    setUnavailable(!!error);
    setSnapshot(error || !data ? null : { note: data.note, serverNow: data.server_now, receivedAt: performance.now(), streamId, viewerId });
  }, [streamId, viewerId]);
  useEffect(() => {
    setSnapshot(null);
    void refresh();
    const focus = () => { void refresh(); };
    window.addEventListener("focus", focus);
    return () => { ++current.current.version; window.removeEventListener("focus", focus); };
  }, [refresh]);
  useRealtimeChannel({ name: `live-note-${streamId}`, enabled: !!streamId && !!snapshot && !unavailable }, (ch) =>
    ch.on("postgres_changes" as never, { event: "*", schema: "public", table: "live_chat_notes", filter: `stream_id=eq.${streamId}` } as never, () => { void refresh(); }),
  );
  const requireSaved = (error: { code?: string; message?: string } | null) => {
    if (error) throw new Error(error.code === "PGRST202" || error.code === "42P01" ? "Timed notes await the approved database update. Nothing was posted." : error.message ?? "The note could not be saved.");
  };
  async function post(content: string, minutes: number) {
    if (!validLiveNote(content, minutes)) throw new Error("Enter 1–200 characters and choose 1–10 minutes.");
    const { error } = await (supabase.rpc as any)("post_live_chat_note", { _stream: streamId, _content: content.trim(), _minutes: minutes });
    requireSaved(error); await refresh();
  }
  async function clear(id: string) {
    const { error } = await (supabase.rpc as any)("clear_live_chat_note", { _id: id });
    requireSaved(error); await refresh();
  }
  return { snapshot: snapshot?.streamId === streamId && snapshot.viewerId === viewerId ? snapshot : null, unavailable, post, clear };
}
export type LiveChatNoteState = ReturnType<typeof useLiveChatNote>;
