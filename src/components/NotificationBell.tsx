import { useState } from "react";
import { Bell, X } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { useNotifications } from "@/hooks/useNotifications";
import { usePersonalProfileLinks } from "@/hooks/usePersonalProfileLinks";
import { socialNotificationLink } from "@/lib/personalProfileLinks";
import { noticeTarget } from "@/lib/notificationLinks";
import { tx } from "@/lib/phase2Text";
import { Button } from "@/components/ui/button";

export function NotificationBell() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const personalLinks = usePersonalProfileLinks();
  const { items, unreadCount, loading, error, reload, markRead } = useNotifications(30);

  if (!user) return null;

  async function openItem(id: string, read: boolean) {
    try { if (!read) await markRead([id]); } catch { toast.error(tx("The notice opened, but its read status couldn’t be saved.")); }
    setOpen(false);
  }

  return (
    <>
      <button onClick={() => setOpen(true)} className="relative flex h-8 w-8 items-center justify-center rounded-full bg-muted" aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}>
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-live px-1 text-[9px] font-bold text-live-foreground">{unreadCount > 9 ? "9+" : unreadCount}</span>}
      </button>
      {open && <div className="fixed inset-0 z-50 flex items-start justify-end bg-background/80 p-4" onClick={() => setOpen(false)}>
        <div role="dialog" aria-label={tx("Recent notifications")} onClick={(event) => event.stopPropagation()} className="mt-12 max-h-[75vh] w-full max-w-sm overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <p className="text-sm font-bold">{tx("Recent notifications")}</p>
            <button onClick={() => setOpen(false)} aria-label={tx("Close notifications")} className="rounded-full p-1 hover:bg-muted"><X className="h-4 w-4" /></button>
          </div>
          <div className="max-h-[55vh] overflow-y-auto">
            {loading && <p role="status" className="px-4 py-6 text-center text-xs text-muted-foreground">{tx("Loading your notifications…")}</p>}
            {error && <div role="alert" className="space-y-3 px-4 py-6 text-center"><p className="text-xs text-muted-foreground">{tx(error)}</p><Button variant="outline" size="sm" onClick={() => void reload()}>{tx("Retry")}</Button></div>}
            {!loading && !error && items.length === 0 && <p className="px-4 py-12 text-center text-xs text-muted-foreground">{tx("No notifications yet.")}</p>}
            {items.slice(0, 8).map((notice) => {
              const inner = <div className={`flex flex-col gap-0.5 border-b border-border/50 px-4 py-3 ${!notice.read ? "bg-primary/5" : ""}`}>
                <p className="text-xs leading-snug">{notice.body}</p>
                <p className="text-[10px] text-muted-foreground">{new Date(notice.created_at).toLocaleString()}</p>
              </div>;
              const target = noticeTarget(notice.type, socialNotificationLink(notice.type, notice.link, personalLinks));
              return target ? <Link key={notice.id} to={target.to as any} {...(target.hash ? { hash: target.hash } : {})} onClick={() => void openItem(notice.id, notice.read)}>{inner}</Link>
                : <button key={notice.id} onClick={() => void openItem(notice.id, notice.read)} className="w-full text-left">{inner}</button>;
            })}
          </div>
          <div className="border-t border-border p-3"><Link to="/notifications" onClick={() => setOpen(false)} className="block rounded-lg bg-primary px-4 py-2.5 text-center text-xs font-bold text-primary-foreground">{tx("Open Notification Center")}</Link></div>
        </div>
      </div>}
    </>
  );
}
