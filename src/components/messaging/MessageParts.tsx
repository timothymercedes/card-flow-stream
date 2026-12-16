import { StorageImage } from '@/components/StorageMedia';
// Shared pieces for private and group conversations: the compact time/delivery mark inside a bubble with its
// small information popover, day separators, the right-click / press-and-hold action menu, Delete for me,
// Forward and pasted-photo preview. Limits and permissions are decided by the database; see messageRules.ts.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, CheckCheck, Clock, Copy, CornerUpLeft, EyeOff, Flag, Forward, Info, MoreHorizontal, Pencil, Pin, Search, Trash2, Undo2, Users, X } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { QUICK_REACTIONS, isMissingSchema } from "@/lib/messaging";
import { ACTION_LABEL, dayLabel, receiptLines, timeLabel, windowEndsAt, type MessageAction, type Receipt } from "@/lib/messageRules";
import { loadInbox, type InboxThread } from "@/lib/inbox";
import { loadGroupInbox, sendGroupMessage, type GroupSummary } from "@/lib/groupChat";
import { groupDb } from "@/hooks/useGroupChat";
import { notifyDirectMessageFn, notifyGroupMessageFn } from "@/lib/commNotify.functions";
import { tx } from "@/lib/phase2Text";

export const HIDE_NOT_READY = "Delete for me turns on after the pending database update is approved.";

/** A compact label between two calendar days. */
export function DaySeparator({ iso }: { iso: string }) {
  return (
    <div role="separator" data-testid="day-separator" className="flex justify-center py-1">
      <span className="rounded-full bg-muted/70 px-2.5 py-0.5 text-[10px] font-semibold text-muted-foreground">{tx(dayLabel(iso))}</span>
    </div>
  );
}

const MARK: Record<Receipt, string> = { sending: "Sending", sent: "Sent", delivered: "Delivered", read: "Read" };

/**
 * The small time inside a bubble, with "Edited" and, on the member's own messages, one check (sent), two
 * checks (delivered) or two gold checks (read). Tapping it shows a small popover with the recorded times,
 * which closes by itself. Nothing is shown that was not recorded.
 */
export function MessageMeta({ sent, edited, receipt, delivered, read, note, open, onOpenChange }: {
  /** A recorded state without its own time, for example "Read by all members" in a group. */
  note?: string | null | undefined;
  sent: string; edited?: string | null | undefined; receipt?: Receipt | null | undefined; delivered?: string | null | undefined; read?: string | null | undefined;
  open: boolean; onOpenChange: (open: boolean) => void;
}) {
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => onOpenChange(false), 5000);
    return () => clearTimeout(t);
  }, [open, onOpenChange]);
  const lines = receiptLines({ sent, delivered: delivered ?? null, read: read ?? null, edited: edited ?? null });
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button type="button" data-testid="message-meta" onClick={(e) => e.stopPropagation()} aria-label={tx("Message information")}
          className="float-right ml-2 mt-1.5 inline-flex select-none items-center gap-1 whitespace-nowrap rounded text-[10px] leading-none opacity-70 hover:opacity-100 focus-visible:opacity-100">
          {edited && <span data-testid="edited-mark">{tx("Edited")}</span>}
          <time dateTime={sent}>{timeLabel(sent)}</time>
          {receipt === "read" ? <CheckCheck className="h-3 w-3 text-gold" aria-label={tx(MARK.read)} data-receipt="read" />
            : receipt === "delivered" ? <CheckCheck className="h-3 w-3" aria-label={tx(MARK.delivered)} data-receipt="delivered" />
            : receipt === "sent" ? <Check className="h-3 w-3" aria-label={tx(MARK.sent)} data-receipt="sent" />
            : receipt === "sending" ? <Clock className="h-3 w-3" aria-label={tx(MARK.sending)} data-receipt="sending" /> : null}
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" data-testid="message-info" className="w-auto min-w-44 max-w-64 p-2.5 text-[11px]" onClick={(e) => e.stopPropagation()}>
        <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-1">
          {lines.map((l) => <Fragment key={l.label}><dt className="text-muted-foreground">{tx(l.label)}</dt><dd className="text-right font-medium">{l.value}</dd></Fragment>)}
        </dl>
        {note && <p className="mt-1.5 border-t border-border pt-1.5 text-muted-foreground">{tx(note)}</p>}
      </PopoverContent>
    </Popover>
  );
}

const ICON: Record<MessageAction, typeof Copy> = {
  reply: CornerUpLeft, copy: Copy, edit: Pencil, forward: Forward, react: Check, pin: Pin, info: Info, delete_for_me: EyeOff, unsend: Undo2, remove: Trash2, report: Flag,
};

/** The compact action menu of one message. It opens from its own button, a right-click or a press-and-hold. */
export function MessageMenu({ open, onOpenChange, actions, onAction, onReact, pinned, own, extraReaction }: {
  open: boolean; onOpenChange: (open: boolean) => void; actions: MessageAction[]; onAction: (a: MessageAction) => void;
  onReact: (emoji: string) => void; pinned?: boolean; own: boolean; extraReaction?: ReactNode;
}) {
  if (!actions.length) return null;
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={tx("Message actions")} data-testid="message-actions" onClick={(e) => e.stopPropagation()}
          className="shrink-0 self-center rounded-full p-1.5 text-muted-foreground opacity-60 hover:bg-muted hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100">
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={own ? "end" : "start"} className="w-56" data-testid="message-menu" onClick={(e) => e.stopPropagation()}>
        {actions.includes("react") && (
          <div className="flex items-center justify-between gap-0.5 border-b border-border px-1 pb-1.5" role="group" aria-label={tx("React")}>
            {QUICK_REACTIONS.map((e) => <button key={e} type="button" onClick={() => { onReact(e); onOpenChange(false); }} aria-label={tx("React {{label}}", { label: e })} className="rounded-lg px-1.5 py-1 text-lg hover:bg-muted">{e}</button>)}
            {extraReaction}
          </div>
        )}
        {actions.filter((a) => a !== "react").map((a) => {
          const Icon = ICON[a];
          const danger = a === "unsend" || a === "remove" || a === "report";
          return (
            <DropdownMenuItem key={a} data-action={a} onSelect={() => onAction(a)} className={danger ? "text-destructive focus:text-destructive" : ""}>
              <Icon className="mr-2 h-4 w-4" aria-hidden="true" />{a === "pin" && pinned ? tx("Unpin") : tx(ACTION_LABEL[a])}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Right-click, press-and-hold and keyboard handlers that open a message's action menu. */
export function usePressMenu(open: (id: string) => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = useCallback(() => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } }, []);
  useEffect(() => clear, [clear]);
  return useCallback((id: string) => ({
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); open(id); },
    onTouchStart: () => { clear(); timer.current = setTimeout(() => { timer.current = null; open(id); }, 500); },
    onTouchEnd: clear, onTouchMove: clear, onTouchCancel: clear,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === "Enter" || e.key === " " || e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) { e.preventDefault(); open(id); }
    },
  }), [open, clear]);
}

/** Re-renders at the moment the three-minute edit and unsend choices of a recent message end. */
export function useMessageClock(sentTimes: readonly string[]): number {
  const [now, setNow] = useState(() => Date.now());
  const key = sentTimes.join("|");
  useEffect(() => {
    const ends = key.split("|").filter(Boolean).map(windowEndsAt).filter((t) => t > Date.now());
    if (!ends.length) return;
    const t = setTimeout(() => setNow(Date.now()), Math.min(...ends) - Date.now() + 60);
    return () => clearTimeout(t);
  }, [key, now]);
  return now;
}

type HideResult = "ok" | "unavailable" | "error";
/**
 * Delete for me: the member's own list of messages hidden from their own view, kept with their account so it
 * follows them to every device. It never removes anyone else's copy.
 */
export function useHiddenMessages(userId: string | undefined, scope: "dm" | "group") {
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const db = supabase as unknown as { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
  useEffect(() => {
    setHidden(new Set());
    if (!userId) return;
    let live = true;
    void db.from("message_hidden_for_me").select("message_id").eq("user_id", userId).eq("scope", scope).limit(5000)
      .then(({ data }: { data: { message_id: string }[] | null }) => { if (live && data) setHidden(new Set(data.map((r) => r.message_id))); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, scope]);
  const hide = useCallback(async (messageId: string): Promise<HideResult> => {
    if (!userId) return "error";
    const { error } = await db.from("message_hidden_for_me").insert({ user_id: userId, scope, message_id: messageId });
    if (error && error.code !== "23505") return isMissingSchema(error) || /permission denied for (table|relation)/i.test(error.message ?? "") ? "unavailable" : "error";
    setHidden((prev) => new Set(prev).add(messageId));
    return "ok";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, scope]);
  return { hidden, hide };
}
/** Runs Delete for me and tells the member what happened. */
export async function hideForMe(hide: (id: string) => Promise<HideResult>, id: string) {
  const r = await hide(id);
  if (r === "ok") toast.success(tx("Deleted for you. Other people still have their copy."));
  else toast.error(r === "unavailable" ? tx(HIDE_NOT_READY) : tx("That could not be done. Please try again."));
}

export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); toast.success(tx("Copied")); }
  catch { toast.error(tx("Your browser did not allow copying. Select the text and copy it instead.")); }
}

/** The image a member pasted into the message box, if any. */
export function pastedImage(e: React.ClipboardEvent): File | null {
  for (const item of Array.from(e.clipboardData?.items ?? [])) {
    if (item.kind === "file" && item.type.startsWith("image/")) return item.getAsFile();
  }
  return null;
}
/** A pasted photo waits here until the member sends or removes it. */
export function PastedPhoto({ file, busy, onSend, onCancel }: { file: File; busy?: boolean; onSend: () => void; onCancel: () => void }) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return (
    <div data-testid="pasted-photo" className="mb-2 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-lg bg-muted p-2 text-xs">
      <StorageImage src={url} alt={tx("Pasted photo preview")} className="h-14 w-14 rounded-md object-cover" />
      <span className="min-w-0"><span className="block truncate font-semibold">{tx("Pasted photo")}</span><span className="text-muted-foreground">{tx("Send it, or remove it to keep typing.")}</span></span>
      <span className="flex items-center gap-1">
        <button type="button" onClick={onSend} disabled={busy} className="rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground disabled:opacity-50">{tx("Send photo")}</button>
        <button type="button" onClick={onCancel} aria-label={tx("Remove pasted photo")} className="rounded-full p-1.5 text-muted-foreground hover:bg-background"><X className="h-4 w-4" /></button>
      </span>
    </div>
  );
}

/**
 * Forward: sends the text of a message the member can already read as a new message of their own, to one of
 * their existing conversations or groups. The usual sending rules of that conversation still decide.
 */
export function ForwardDialog({ userId, username, text, onClose }: { userId: string; username: string | null | undefined; text: string | null; onClose: () => void }) {
  const [threads, setThreads] = useState<InboxThread[]>([]);
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const notifyDm = useServerFn(notifyDirectMessageFn);
  const notifyGroup = useServerFn(notifyGroupMessageFn);
  const open = text !== null;
  useEffect(() => {
    if (!open) return;
    let live = true; setLoading(true); setQ("");
    void Promise.all([loadInbox(userId).catch(() => null), loadGroupInbox(groupDb)]).then(([inbox, g]) => {
      if (!live) return;
      setThreads((inbox?.threads ?? []).filter((t) => !t.pending));
      setGroups(g.status === "ok" ? (g.value ?? []).filter((r) => r.status === "active") : []);
      setLoading(false);
    });
    return () => { live = false; };
  }, [open, userId]);
  const needle = q.trim().toLowerCase();
  const people = threads.filter((t) => !needle || String(t.profile?.username ?? "").toLowerCase().includes(needle));
  const rooms = groups.filter((g) => !needle || g.name.toLowerCase().includes(needle));

  async function toPerson(t: InboxThread) {
    if (!text) return;
    setBusy(t.uid);
    const id = crypto.randomUUID();
    const { error } = await (supabase as unknown as { from: (t: string) => any }).from("direct_messages") // eslint-disable-line @typescript-eslint/no-explicit-any
      .insert({ id, sender_id: userId, sender_username: username || "user", recipient_id: t.uid, content: text.slice(0, 2000), kind: "text" });
    setBusy(null);
    if (error) return toast.error(error.message || tx("That could not be sent."));
    void notifyDm({ data: { messageId: id } }).catch(() => {});
    toast.success(tx("Forwarded to @{{label}}", { label: t.profile?.username ?? "user" })); onClose();
  }
  async function toGroup(g: GroupSummary) {
    if (!text) return;
    setBusy(g.group_id);
    const r = await sendGroupMessage(groupDb, g.group_id, text.slice(0, 2000));
    setBusy(null);
    if (r.status !== "ok") return toast.error(r.status === "unavailable" ? tx("Group chats are not available right now.") : tx(r.message));
    if (r.value.id) void notifyGroup({ data: { messageId: r.value.id } }).catch(() => {});
    toast.success(tx("Forwarded to {{label}}", { label: g.name })); onClose();
  }
  const row = "grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-muted disabled:opacity-50";
  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-sm" data-testid="forward-dialog">
        <DialogHeader><DialogTitle>{tx("Forward message")}</DialogTitle><DialogDescription className="line-clamp-2 [overflow-wrap:anywhere]">{text}</DialogDescription></DialogHeader>
        <label className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 rounded-lg bg-input px-3 py-2">
          <Search className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx("Search your chats")} aria-label={tx("Search your chats")} className="min-w-0 bg-transparent text-sm outline-hidden" />
        </label>
        <div className="max-h-72 space-y-0.5 overflow-y-auto overscroll-contain">
          {loading && <p className="py-6 text-center text-xs text-muted-foreground">{tx("Loading your chats…")}</p>}
          {!loading && people.length + rooms.length === 0 && <p className="py-6 text-center text-xs text-muted-foreground">{tx("No chat matches. You can forward to people and groups you already chat with.")}</p>}
          {rooms.map((g) => (
            <button key={g.group_id} type="button" disabled={!!busy} onClick={() => void toGroup(g)} className={row}>
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gold/15 text-gold"><Users className="h-4 w-4" aria-hidden="true" /></span>
              <span className="min-w-0"><span className="block truncate text-sm font-semibold">{g.name}</span><span className="text-[11px] text-muted-foreground">{tx("{{label}} members", { label: g.member_count })}</span></span>
            </button>
          ))}
          {people.map((t) => (
            <button key={t.uid} type="button" disabled={!!busy} onClick={() => void toPerson(t)} className={row}>
              <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-primary/20 text-xs font-bold text-primary">
                {t.profile?.avatar_url ? <StorageImage src={t.profile.avatar_url} alt="" className="h-full w-full object-cover" /> : String(t.profile?.username?.[0] ?? "U").toUpperCase()}
              </span>
              <span className="min-w-0 truncate text-sm font-semibold">@{t.profile?.username ?? "user"}</span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
