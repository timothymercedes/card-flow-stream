import { StorageImage } from '@/components/StorageMedia';
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { MessageCircle, X, BellOff, Inbox as InboxIcon, Users } from "lucide-react";
import type { InboxThread } from "@/lib/inbox";
import type { GroupSummary } from "@/lib/groupChat";
import { chatPreview, countLabel, groupListName, mergeChats } from "@/lib/unifiedInbox";

/**
 * Floating shortcut to the member's conversations, shown on every page except Messages itself.
 * `unread` is the same unread private + group message count as the Chats tab; opening the bubble marks nothing as read.
 */
export function MessagesBubble({ threads, groups, unread, requestCount }: { threads: InboxThread[]; groups: GroupSummary[]; unread: number; requestCount: number }) {
  const rows = mergeChats(threads, groups);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const close = () => setOpen(false);

  if (!open) return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-label={unread > 0 ? `Messages, ${unread} unread` : "Messages"}
      title="Messages"
      className="fixed bottom-40 right-4 z-[39] flex h-12 w-12 items-center justify-center rounded-full bg-card text-primary shadow-xl ring-2 ring-primary/50 transition hover:scale-105"
    >
      <MessageCircle className="h-6 w-6" aria-hidden="true" />
      {unread > 0 && <span data-testid="bubble-unread" aria-hidden="true" className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-live px-1 text-[10px] font-bold text-live-foreground">{countLabel(unread)}</span>}
    </button>
  );

  return (
    <div role="dialog" aria-label="Messages" className="fixed bottom-40 right-4 z-[39] flex max-h-[min(28rem,calc(100dvh-14rem))] w-[340px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
      <div className="flex items-center justify-between border-b border-border bg-background/60 px-3 py-2.5">
        <p className="flex items-center gap-2 text-sm font-bold"><MessageCircle className="h-4 w-4 text-primary" aria-hidden="true" />Messages</p>
        <button type="button" onClick={close} aria-label="Close messages" className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-muted"><X className="h-4 w-4" /></button>
      </div>
      {requestCount > 0 && (
        <Link to="/messages" search={{ tab: "requests" }} onClick={close} className="flex items-center gap-2 border-b border-border px-3 py-2 text-xs font-semibold text-primary hover:bg-muted">
          <InboxIcon className="h-3.5 w-3.5" aria-hidden="true" />{requestCount} request{requestCount !== 1 ? "s" : ""} waiting
        </Link>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5">
        {rows.length === 0 && <p className="px-3 py-8 text-center text-xs text-muted-foreground">No conversations yet. Open someone's profile and tap Message to start one.</p>}
        {rows.slice(0, 12).map((row) => {
          const inner = (
            <>
              <span className="min-w-0">
                <span className={`block truncate text-sm ${row.unread ? "font-bold" : "font-semibold"}`}>{row.kind === "dm" ? `@${row.thread.profile?.username || "user"}` : groupListName(row.group.name)}{row.muted && <BellOff className="ml-1 inline h-3 w-3 text-muted-foreground" aria-label="Muted" />}</span>
                <span className={`block truncate text-xs ${row.unread ? "text-foreground" : "text-muted-foreground"}`}>{chatPreview(row, "This message was unsent")}</span>
              </span>
              {row.unread > 0 && <span className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground" aria-label={`${row.unread} unread`}>{countLabel(row.unread)}</span>}
            </>
          );
          const cls = "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 rounded-xl px-2 py-2 hover:bg-muted";
          if (row.kind === "group") return (
            <Link key={row.key} to="/messages/group/$groupId" params={{ groupId: row.group.group_id }} onClick={close} className={cls}>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold/15 text-gold"><Users className="h-4 w-4" aria-hidden="true" /></span>
              {inner}
            </Link>
          );
          const t = row.thread;
          return (
            <Link key={row.key} to="/messages/$userId" params={{ userId: t.uid }} onClick={close} className={cls}>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/20 text-sm font-bold text-primary">
                {t.profile?.avatar_url ? <StorageImage src={t.profile.avatar_url} alt="" className="h-full w-full object-cover" /> : (t.profile?.username?.[0] || "U").toUpperCase()}
              </span>
              {inner}
            </Link>
          );
        })}
      </div>
      <Link to="/messages" onClick={close} className="border-t border-border px-3 py-2.5 text-center text-xs font-bold text-primary hover:bg-muted">Open all messages</Link>
    </div>
  );
}
