import { useEffect, useState } from "react";
import { Pin, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LIVE_NOTE_MINUTES, noteCountdown, noteSecondsLeft, validLiveNote } from "@/lib/liveNoteRules";
import type { LiveChatNoteState } from "@/hooks/useLiveChatNote";

export function LiveNoteComposer({ notes, onPosted }: { notes: LiveChatNoteState; onPosted?: () => void }) {
  const [content, setContent] = useState("");
  const [minutes, setMinutes] = useState(5);
  const [busy, setBusy] = useState(false);
  return <fieldset className="space-y-2 rounded-xl bg-muted p-3">
    <legend className="text-sm font-semibold">Promo / Note</legend>
    <p className="text-xs text-muted-foreground">Stays on screen while messages scroll. On phones it shows by the show title as a note from you, so the chat stays open. Everyone sees the countdown.</p>
    {notes.unavailable && <p role="status" className="text-xs text-muted-foreground">Timed notes are awaiting the database update.</p>}
    <label className="block text-xs font-semibold">Note text<textarea aria-label="Note text" value={content} onChange={(e) => setContent(e.target.value)} maxLength={200} rows={2} className="mt-1 w-full rounded-lg bg-background p-2 text-sm" /></label>
    <p className="text-right text-xs text-muted-foreground">{content.length}/200</p>
    <div role="group" aria-label="Note duration" className="grid grid-cols-5 gap-1">
      {LIVE_NOTE_MINUTES.map((m) => <Button key={m} type="button" variant={minutes === m ? "default" : "outline"} aria-pressed={minutes === m} onClick={() => setMinutes(m)} className="min-h-11 px-1 text-xs">{m} min</Button>)}
    </div>
    <Button type="button" className="min-h-11 w-full" disabled={busy || !validLiveNote(content, minutes)} onClick={async () => {
      setBusy(true); try { await notes.post(content, minutes); setContent(""); toast.success("Note posted"); onPosted?.(); }
      catch (e) { toast.error(e instanceof Error ? e.message : "The note could not be saved"); } finally { setBusy(false); }
    }}>{busy ? "Posting…" : "Post timed note"}</Button>
  </fieldset>;
}

/** The timed note. "chat" pins it above a chat column; "stage" is the small card by the show title used on phones
 *  and upright tablets, where a banner inside the short chat strip left no room for messages. */
export function LiveNoteBanner({ notes, isStaff, variant = "chat", from = "seller" }: { notes: LiveChatNoteState; isStaff: boolean; variant?: "chat" | "stage"; from?: "seller" | "host" }) {
  const [clock, setClock] = useState(0);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const snapshot = notes.snapshot;
  useEffect(() => {
    if (!snapshot?.note) return;
    const tick = () => setClock(performance.now()); tick();
    const timer = setInterval(tick, 1000); return () => clearInterval(timer);
  }, [snapshot]);
  if (!snapshot?.note) return null;
  const n = snapshot.note;
  const left = noteSecondsLeft(n.expires_at, snapshot.serverNow, Math.max(0, clock - snapshot.receivedAt));
  if (!left) return null;
  const clear = async () => { setBusy(true); try { await notes.clear(n.id); } catch (e) { toast.error(e instanceof Error ? e.message : "The note could not be cleared"); } finally { setBusy(false); } };
  if (variant === "stage") return <aside aria-label={`Note from ${from}`} data-testid="live-note-stage" className="pointer-events-auto grid w-fit max-w-[min(100%,18rem)] grid-cols-[minmax(0,1fr)_auto] items-start gap-1 rounded-lg border border-primary/40 bg-background/90 py-1 pl-2 pr-1 text-xs text-foreground shadow-md">
    <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} title={open ? "Show less" : "Show the whole note"} className="min-w-0 text-left">
      <span className="flex items-center gap-1 text-[10px] font-bold uppercase text-primary"><Pin className="size-3 shrink-0" /><span className="truncate">Note from {from}</span><span role="timer" aria-label="Note time remaining" className="shrink-0 tabular-nums">· {noteCountdown(left)}</span></span>
      <span className={`block break-words font-normal ${open ? "max-h-32 overflow-y-auto" : "line-clamp-2"}`}>{n.content}</span>
    </button>
    {isStaff && <button type="button" aria-label="Clear promo note" disabled={busy} onClick={clear} className="flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-full"><X className="size-4" /></button>}
  </aside>;
  return <aside aria-label="Pinned promo note" data-testid="live-note-banner" className="grid shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2 border-b border-primary/30 bg-primary/15 px-3 py-2 text-sm">
    <Pin className="mt-1 size-4 shrink-0 text-primary" />
    <div className="min-w-0"><p className="text-[10px] font-bold uppercase text-primary">Promo / Note · @{n.author_username}</p><p className="max-h-20 overflow-y-auto break-words text-foreground">{n.content}</p></div>
    <div className="flex flex-col items-end"><span role="timer" aria-label="Note time remaining" className="tabular-nums text-xs font-bold text-primary">{noteCountdown(left)}</span>
      {isStaff && <button type="button" aria-label="Clear promo note" disabled={busy} className="flex min-h-11 min-w-11 items-center justify-center" onClick={async () => {
        setBusy(true); try { await notes.clear(n.id); } catch (e) { toast.error(e instanceof Error ? e.message : "The note could not be cleared"); } finally { setBusy(false); }
      }}><X className="size-4" /></button>}
    </div>
  </aside>;
}
