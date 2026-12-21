// Live chat additions kept in one place so the show page's auction code stays untouched:
// reactions, replies, pinned comment, comment removal, photo sharing, searchable history and the moderation log.
import { photoReviewProblem, photoView } from "@/lib/livePhotoReview";
import { ringLiveDoorbell } from "@/lib/liveDoorbell";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CornerUpLeft, ImagePlus, Pin, PinOff, Search, ShieldCheck, Trash2, Wrench, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useRealtimeChannel } from "@/lib/realtime";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmojiPicker } from "@/components/messaging/EmojiPicker";
import { MessageAttachment, uploadMessageFile } from "@/components/messaging/media";
import { notifyChatMessageFn, notifyReactionFn } from "@/lib/commNotify.functions";
import { NOT_READY_MSG, attachmentProblem, isMissingSchema } from "@/lib/messaging";

type ChatRow = { id: string; user_id?: string | null; username?: string | null; content: string; created_at?: string; reply_to_id?: string | null; image_path?: string | null; image_status?: string | null; deleted_at?: string | null; pinned_at?: string | null };
type Tally = Map<string, { count: number; mine: boolean }>;
const LIVE_QUICK = ["🔥", "❤️", "😂", "👏"];

export function useLiveChatExtras(streamId: string, userId: string | undefined) {
  const db = supabase as any;
  const [reactions, setReactions] = useState<{ message_id: string; user_id: string; emoji: string }[]>([]);
  const [flags, setFlags] = useState<{ removed: Set<string>; pinned: ChatRow | null }>({ removed: new Set(), pinned: null });
  const [replyTo, setReplyTo] = useState<ChatRow | null>(null);
  const [photo, setPhoto] = useState<{ path: string; preview: string } | null>(null);
  const [photosEnabled, setPhotosEnabledState] = useState(false);
  const [uploading, setUploading] = useState(false);
  const notifyChat = useServerFn(notifyChatMessageFn);
  const notifyReact = useServerFn(notifyReactionFn);

  // Realtime only says "something changed"; the content is always re-read through the member's own access.
  const refresh = useCallback(async () => {
    const [rx, marks, settings] = await Promise.all([
      db.from("message_reactions").select("message_id, user_id, emoji").eq("scope", "live").eq("stream_id", streamId).order("created_at", { ascending: false }).limit(1000),
      db.from("chat_messages").select("id, user_id, username, content, deleted_at, pinned_at").eq("stream_id", streamId).eq("audience", "public")
        .or("deleted_at.not.is.null,pinned_at.not.is.null").order("created_at", { ascending: false }).limit(300),
      db.from("stream_chat_settings").select("photos_enabled").eq("stream_id", streamId).maybeSingle(),
    ]);
    if (!rx.error) setReactions(rx.data ?? []);
    if (!marks.error) setFlags({
      removed: new Set((marks.data ?? []).filter((r: any) => r.deleted_at).map((r: any) => r.id)),
      pinned: (marks.data ?? []).find((r: any) => r.pinned_at && !r.deleted_at) ?? null,
    });
    if (!settings.error) setPhotosEnabledState(!!settings.data?.photos_enabled);
  }, [db, streamId]);
  useEffect(() => { void refresh(); }, [refresh]);
  useRealtimeChannel({ name: `live-chat-extras-${streamId}`, enabled: !!streamId }, (ch) => ch
    .on("postgres_changes" as any, { event: "UPDATE", schema: "public", table: "chat_messages", filter: `stream_id=eq.${streamId}` } as any, () => void refresh())
    .on("postgres_changes" as any, { event: "*", schema: "public", table: "message_reactions", filter: `stream_id=eq.${streamId}` } as any, () => void refresh())
    .on("postgres_changes" as any, { event: "*", schema: "public", table: "stream_chat_settings", filter: `stream_id=eq.${streamId}` } as any, () => void refresh()));

  const tallies = useMemo(() => {
    const map = new Map<string, Tally>();
    for (const r of reactions) {
      const per = map.get(r.message_id) ?? new Map(); const cur = per.get(r.emoji) ?? { count: 0, mine: false };
      per.set(r.emoji, { count: cur.count + 1, mine: cur.mine || r.user_id === userId }); map.set(r.message_id, per);
    }
    return map;
  }, [reactions, userId]);

  async function react(m: ChatRow, emoji: string) {
    if (!userId) return toast.error("Sign in to react");
    const mine = reactions.some((r) => r.message_id === m.id && r.user_id === userId && r.emoji === emoji);
    if (mine) {
      setReactions((p) => p.filter((r) => !(r.message_id === m.id && r.user_id === userId && r.emoji === emoji)));
      await db.from("message_reactions").delete().eq("scope", "live").eq("message_id", m.id).eq("user_id", userId).eq("emoji", emoji);
      return;
    }
    const { error } = await db.from("message_reactions").insert({ scope: "live", message_id: m.id, user_id: userId, emoji, stream_id: streamId });
    if (error) return toast.error(isMissingSchema(error) ? NOT_READY_MSG : "You can't react here right now");
    setReactions((p) => [{ message_id: m.id, user_id: userId, emoji }, ...p]);
    if (m.user_id && m.user_id !== userId) void notifyReact({ data: { scope: "live", messageId: m.id, emoji } }).catch(() => {});
  }
  async function remove(m: ChatRow, reason?: string) {
    const { error } = await (supabase.rpc as any)("chat_remove_message", { _id: m.id, _reason: reason ?? null });
    if (error) return toast.error(isMissingSchema(error) ? NOT_READY_MSG : error.message);
    setFlags((f) => ({ removed: new Set([...f.removed, m.id]), pinned: f.pinned?.id === m.id ? null : f.pinned }));
    toast.success("Comment removed");
  }
  async function pin(m: ChatRow, on: boolean) {
    const { error } = await (supabase.rpc as any)("chat_pin_message", { _id: m.id, _pin: on });
    if (error) return toast.error(isMissingSchema(error) ? NOT_READY_MSG : error.message);
    setFlags((f) => ({ ...f, pinned: on ? m : null }));
  }
  async function attachPhoto(file: File) {
    if (!userId) return;
    const problem = attachmentProblem({ type: file.type, size: Math.max(file.size, 1) }, ["image"]);
    if (problem || file.size > 5 * 1024 * 1024) return toast.error(problem ?? "Live chat photos can be up to 5 MB");
    setUploading(true);
    try { setPhoto({ path: await uploadMessageFile(`live/${streamId}/${userId}`, file, file.type), preview: URL.createObjectURL(file) }); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Upload failed"); }
    finally { setUploading(false); }
  }
  async function setPhotosEnabled(on: boolean) {
    if (!userId) return;
    const { error } = await db.from("stream_chat_settings").upsert({ stream_id: streamId, photos_enabled: on, updated_by: userId, updated_at: new Date().toISOString() }, { onConflict: "stream_id" });
    if (error) return toast.error(isMissingSchema(error) ? NOT_READY_MSG : error.message);
    setPhotosEnabledState(on);
  }
  /** Host or moderator decision on a viewer's photo. The database decides who may answer; the first answer stands. */
  async function reviewPhoto(m: ChatRow, approve: boolean) {
    const { error } = await (db.rpc as any)("review_live_chat_photo", { _message: m.id, _approve: approve });
    if (error) return toast.error(photoReviewProblem(error));
    toast.success(approve ? "Photo approved — everyone can see it now." : "Photo declined.");
    ringLiveDoorbell(streamId, "photo");
  }
  /** Extra fields for the next public comment; clears the reply and photo once taken. */
  function takeDraft() {
    const draft = { reply_to_id: replyTo?.id ?? null, image_path: photo?.path ?? null };
    setReplyTo(null); setPhoto(null);
    return draft;
  }
  const announce = useCallback((messageId: string) => { void notifyChat({ data: { messageId } }).catch(() => {}); }, [notifyChat]);

  return { tallies, removed: flags.removed, pinned: flags.pinned, replyTo, setReplyTo, photo, setPhoto, photosEnabled, setPhotosEnabled, uploading, react, remove, pin, attachPhoto, reviewPhoto, takeDraft, announce, refresh };
}
export type LiveChatExtras = ReturnType<typeof useLiveChatExtras>;

/** Shown inside each comment: reply quote, photo, reactions and the reply / react / pin / remove controls. */
export function LiveCommentExtras({ m, parent, extras, isStaff, meId }: { m: ChatRow; parent?: ChatRow | null; extras: LiveChatExtras; isStaff: boolean; meId?: string }) {
  const tally = extras.tallies.get(m.id);
  const own = !!meId && m.user_id === meId;
  return (
    <span className="block">
      {parent && <span className="mt-0.5 block truncate border-l-2 border-white/40 pl-1.5 text-[11px] text-white/70">↪ @{parent.username}: {extras.removed.has(parent.id) ? "removed" : parent.content}</span>}
      {m.image_path && (() => {
        // A viewer's photo waits for the host or a moderator. Until one approves, only the sender and the show's
        // team are sent the picture itself (the server refuses everyone else); a declined photo is shown to nobody.
        const view = photoView(m.image_status, { staff: isStaff, own });
        const picture = <span className="mt-1 block max-w-[220px]"><MessageAttachment message={{ id: m.id, kind: "attachment", attachment: { mime: "image/jpeg" } }} scope="live" /></span>;
        if (view === "show") return picture;
        if (view === "declined") return <span data-testid="photo-declined" className="mt-1 block text-[11px] italic text-white/60">📷 This photo was not approved.</span>;
        if (view === "waiting") return <span data-testid="photo-waiting" className="mt-1 block text-[11px] italic text-white/60">📷 Photo waiting for the host or a moderator to approve.</span>;
        return (
          <span data-testid="photo-review" className="mt-1 block rounded-lg bg-black/40 p-1.5 ring-1 ring-amber-300/40">
            <span className="block text-[11px] font-bold text-amber-200">{view === "own" ? "Waiting for approval — only you and the show's team can see this." : "Photo waiting for your approval"}</span>
            {picture}
            {view === "review" && (
              <span className="mt-1 flex gap-1.5">
                <button type="button" data-testid="photo-approve" onClick={() => void extras.reviewPhoto(m, true)} className="min-h-9 flex-1 rounded-full bg-emerald-500/25 px-3 text-[12px] font-bold text-emerald-100 ring-1 ring-emerald-400/40">Approve</button>
                <button type="button" data-testid="photo-decline" onClick={() => void extras.reviewPhoto(m, false)} className="min-h-9 flex-1 rounded-full bg-rose-500/25 px-3 text-[12px] font-bold text-rose-100 ring-1 ring-rose-400/40">Decline</button>
              </span>
            )}
          </span>
        );
      })()}
      <span className="mt-0.5 flex flex-wrap items-center gap-1">
        {tally && [...tally.entries()].map(([emoji, v]) => (
          <button key={emoji} type="button" onClick={() => extras.react(m, emoji)} aria-label={`${emoji} ${v.count}`} className={`rounded-full px-1.5 text-[11px] ring-1 ${v.mine ? "bg-white/25 ring-white/60" : "bg-black/30 ring-white/15"}`}>{emoji}{v.count > 1 ? ` ${v.count}` : ""}</button>
        ))}
        {meId && (
          <>
            {LIVE_QUICK.slice(0, 2).map((e) => <button key={e} type="button" onClick={() => extras.react(m, e)} aria-label={`React ${e}`} className="rounded-full px-1 text-[12px] opacity-60 hover:opacity-100">{e}</button>)}
            <EmojiPicker onPick={(e) => extras.react(m, e)} label="More reactions" className="rounded-full p-0.5 text-white/50 hover:text-white [&_svg]:h-3 [&_svg]:w-3" />
            <button type="button" onClick={() => extras.setReplyTo(m)} aria-label={`Reply to @${m.username}`} className="rounded-full p-0.5 text-white/50 hover:text-white"><CornerUpLeft className="h-3 w-3" /></button>
          </>
        )}
        {isStaff && <button type="button" onClick={() => extras.pin(m, extras.pinned?.id !== m.id)} aria-label={extras.pinned?.id === m.id ? "Unpin comment" : "Pin comment"} className="rounded-full p-0.5 text-white/50 hover:text-white">{extras.pinned?.id === m.id ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}</button>}
        {(isStaff || own) && <button type="button" onClick={() => { if (window.confirm(own ? "Remove your comment?" : `Remove this comment by @${m.username}?`)) void extras.remove(m); }} aria-label="Remove comment" className="rounded-full p-0.5 text-white/50 hover:text-rose-300"><Trash2 className="h-3 w-3" /></button>}
      </span>
    </span>
  );
}

export function LivePinnedComment({ extras, isStaff }: { extras: LiveChatExtras; isStaff: boolean }) {
  const p = extras.pinned;
  if (!p) return null;
  return (
    <div className="mb-1.5 grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-1.5 rounded-2xl bg-primary/85 px-3 py-1.5 text-[13px] text-primary-foreground shadow-lg">
      <Pin className="mt-0.5 h-3.5 w-3.5" />
      <span className="min-w-0 break-words"><span className="font-bold">@{p.username}</span> {p.content}</span>
      {isStaff && <button type="button" onClick={() => extras.pin(p, false)} aria-label="Unpin comment" className="rounded-full p-0.5 opacity-80 hover:opacity-100"><X className="h-3.5 w-3.5" /></button>}
    </div>
  );
}

/** Above the comment box: who you are replying to, the photo about to be sent, and the photo button. */
export function LiveComposerExtras({ extras, isStaff, signedIn }: { extras: LiveChatExtras; isStaff: boolean; signedIn: boolean }) {
  const file = useRef<HTMLInputElement>(null);
  const canPhoto = signedIn && (isStaff || extras.photosEnabled);
  if (!extras.replyTo && !extras.photo && !canPhoto) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-white">
      {extras.replyTo && (
        <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-black/60 px-2 py-1"><CornerUpLeft className="h-3 w-3 shrink-0" /><span className="truncate">Replying to @{extras.replyTo.username}</span>
          <button type="button" onClick={() => extras.setReplyTo(null)} aria-label="Cancel reply"><X className="h-3 w-3" /></button></span>
      )}
      {extras.photo && (
        <span className="inline-flex items-center gap-1 rounded-full bg-black/60 py-0.5 pl-0.5 pr-2"><img src={extras.photo.preview} alt="Photo to send" className="h-6 w-6 rounded-full object-cover" />Photo attached
          <button type="button" onClick={() => extras.setPhoto(null)} aria-label="Remove photo"><X className="h-3 w-3" /></button></span>
      )}
      {canPhoto && !extras.photo && (
        <>
          <input ref={file} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void extras.attachPhoto(f); }} />
          <button type="button" disabled={extras.uploading} onClick={() => file.current?.click()} className="inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-1 disabled:opacity-50"><ImagePlus className="h-3 w-3" />{extras.uploading ? "Uploading…" : "Photo"}</button>
        </>
      )}
    </div>
  );
}

/** Host and moderator tools: search the show's chat, pin or remove comments, photo sharing switch and the moderation log. */
export function LiveChatTools({ streamId, extras, isHost, children }: { streamId: string; extras: LiveChatExtras; isHost: boolean; children?: ReactNode }) {
  const db = supabase as any;
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"history" | "log">("history");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<ChatRow[]>([]);
  const [log, setLog] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);

  const search = useCallback(async () => {
    setBusy(true);
    let query = db.from("chat_messages").select("*").eq("stream_id", streamId).eq("audience", "public").eq("is_system", false).order("created_at", { ascending: false }).limit(100);
    const words = q.trim().replace(/[%_,()]/g, " ").trim();
    if (words) query = query.or(`content.ilike.%${words}%,username.ilike.%${words}%`);
    const { data } = await query;
    setRows(data ?? []); setBusy(false);
  }, [db, streamId, q]);
  useEffect(() => {
    if (!open) return;
    if (tab === "history") void search();
    else (supabase.rpc as any)("stream_moderation_log", { _stream: streamId }).then(({ data, error }: any) => setLog(error ? [] : data ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tab]);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Chat tools" title="Chat tools" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white"><Wrench className="h-4 w-4" /></button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85dvh] max-w-md overflow-y-auto">
          <DialogHeader><DialogTitle className="flex items-center gap-2 text-base"><ShieldCheck className="h-4 w-4" /> Chat tools</DialogTitle></DialogHeader>
          {children}
          {isHost && (
            <button type="button" role="switch" aria-checked={extras.photosEnabled} onClick={() => extras.setPhotosEnabled(!extras.photosEnabled)} className="flex w-full items-start justify-between gap-3 rounded-xl bg-muted p-3 text-left">
              <span><span className="block text-sm font-semibold">Viewers can share photos</span><span className="block text-[11px] text-muted-foreground">Off by default. You and your moderators can always share and can remove any photo.</span></span>
              <span className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full ${extras.photosEnabled ? "bg-primary" : "bg-muted-foreground/30"}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${extras.photosEnabled ? "left-[18px]" : "left-0.5"}`} /></span>
            </button>
          )}
          <div className="flex gap-2">
            {(["history", "log"] as const).map((t) => <button key={t} type="button" onClick={() => setTab(t)} className={`flex-1 rounded-full py-1.5 text-xs font-bold ${tab === t ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>{t === "history" ? "Chat history" : "Moderation log"}</button>)}
          </div>
          {tab === "history" ? (
            <div className="space-y-2">
              <form onSubmit={(e) => { e.preventDefault(); void search(); }} className="flex gap-2">
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search words or a username" aria-label="Search chat" className="min-w-0 flex-1 rounded-lg bg-input px-3 py-2 text-sm outline-hidden" />
                <button disabled={busy} aria-label="Search" className="rounded-lg bg-primary px-3 text-primary-foreground disabled:opacity-50"><Search className="h-4 w-4" /></button>
              </form>
              {rows.length === 0 && <p className="py-6 text-center text-xs text-muted-foreground">{busy ? "Searching…" : "No comments found"}</p>}
              {rows.map((m) => {
                const gone = !!m.deleted_at || extras.removed.has(m.id);
                return (
                  <div key={m.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 rounded-lg bg-muted px-3 py-2 text-sm">
                    <span className="min-w-0"><span className="block text-[11px] text-muted-foreground">@{m.username} · {m.created_at ? new Date(m.created_at).toLocaleTimeString() : ""}</span>
                      <span className={`block break-words ${gone ? "italic text-muted-foreground" : ""}`}>{gone ? "Removed" : m.content}</span></span>
                    {!gone && (
                      <span className="flex shrink-0 gap-1">
                        <button type="button" onClick={() => extras.pin(m, extras.pinned?.id !== m.id)} aria-label={extras.pinned?.id === m.id ? "Unpin" : "Pin"} className="rounded-full p-1.5 hover:bg-background">{extras.pinned?.id === m.id ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}</button>
                        <button type="button" onClick={async () => { await extras.remove(m); void search(); }} aria-label="Remove" className="rounded-full p-1.5 text-rose-500 hover:bg-background"><Trash2 className="h-3.5 w-3.5" /></button>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-1">
              {log === null && <p className="py-6 text-center text-xs text-muted-foreground">Loading…</p>}
              {log?.length === 0 && <p className="py-6 text-center text-xs text-muted-foreground">No moderation actions in this show yet.</p>}
              {(log ?? []).map((r, i) => (
                <p key={i} className="rounded-lg bg-muted px-3 py-2 text-xs">
                  <span className="text-muted-foreground">{new Date(r.at).toLocaleTimeString()} · </span>
                  <span className="font-semibold">{String(r.kind).replace(/^comment_/, "comment ").replace(/_/g, " ")}</span>
                  {r.target_username ? ` · @${r.target_username}` : ""}{r.actor_username ? ` · by @${r.actor_username}` : ""}{r.detail ? ` · ${r.detail}` : ""}
                </p>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
