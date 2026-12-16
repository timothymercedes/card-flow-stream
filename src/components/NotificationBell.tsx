import { useState } from "react";
import { Bell, X } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { useNotifications } from "@/hooks/useNotifications";
import { usePersonalProfileLinks } from "@/hooks/usePersonalProfileLinks";
import { socialNotificationLink } from "@/lib/personalProfileLinks";
import { noticeTarget } from "@/lib/notificationLinks";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTrigger, DialogContent, DialogTitle } from "@/components/ui/dialog";

export function NotificationBell() {
  useTxLanguage();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const personalLinks = usePersonalProfileLinks();
  const { items, unreadCount, loading, error, reload, markRead, markAllRead, clearNotices, clearAll } = useNotifications(30);
  const act = (run: () => Promise<void>) => void run().catch(() => toast.error(tx("That didn’t save. Please try again.")));

  if (!user) return null;

  async function openItem(id: string, read: boolean) {
    try { if (!read) await markRead([id]); } catch { toast.error(tx("The notice opened, but its read status couldn’t be saved.")); }
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><button className="relative flex h-8 w-8 items-center justify-center rounded-full bg-muted" aria-label={unreadCount ? tx("Notifications, {{count}} unread", { count: unreadCount }) : tx("Notifications")}>
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-live px-1 text-[9px] font-bold text-live-foreground">{unreadCount > 9 ? "9+" : unreadCount}</span>}
      </button></DialogTrigger>
        <DialogContent aria-describedby={undefined} className="max-h-[75dvh] w-[calc(100%-2rem)] max-w-sm gap-0 overflow-hidden p-0">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <DialogTitle className="text-sm font-bold">{tx("Recent notifications")}</DialogTitle>
          </div>
          {items.length > 0 && <div className="flex items-center gap-2 border-b border-border px-4 py-2">
            <Button variant="outline" size="sm" disabled={unreadCount === 0} onClick={() => act(markAllRead)}>{tx("Mark All as Read")}</Button>
            <Button variant="outline" size="sm" onClick={() => act(clearAll)}>{tx("Clear All")}</Button>
          </div>}
          <div className="max-h-[55dvh] overflow-y-auto">
            {loading && <p role="status" className="px-4 py-6 text-center text-xs text-muted-foreground">{tx("Loading your notifications…")}</p>}
            {error && <div role="alert" className="space-y-3 px-4 py-6 text-center"><p className="text-xs text-muted-foreground">{tx(error)}</p><Button variant="outline" size="sm" onClick={() => void reload()}>{tx("Retry")}</Button></div>}
            {!loading && !error && items.length === 0 && <p className="px-4 py-12 text-center text-xs text-muted-foreground">{tx("No notifications yet.")}</p>}
            {items.slice(0, 8).map((notice) => {
              const inner = <div className={`flex flex-col gap-0.5 border-b border-border/50 px-4 py-3 ${!notice.read ? "bg-primary/5" : ""}`}>
                <p className="text-xs leading-snug">{notice.body}</p>
                <p className="text-[10px] text-muted-foreground">{new Date(notice.created_at).toLocaleString()}</p>
              </div>;
              const target = noticeTarget(notice.type, socialNotificationLink(notice.type, notice.link, personalLinks));
              return <div key={notice.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start">
                {target ? <Link to={target.to as any} {...(target.hash ? { hash: target.hash } : {})} onClick={() => void openItem(notice.id, notice.read)}>{inner}</Link>
                  : <button onClick={() => void openItem(notice.id, notice.read)} className="w-full text-left">{inner}</button>}
                <button type="button" onClick={() => act(() => clearNotices([notice.id]))} aria-label={tx("Dismiss notification")} className="m-1 flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"><X className="h-3.5 w-3.5" /></button>
              </div>;
            })}
          </div>
          <div className="border-t border-border p-3"><Link to="/notifications" onClick={() => setOpen(false)} className="block rounded-lg bg-primary px-4 py-2.5 text-center text-xs font-bold text-primary-foreground">{tx("Open Notification Center")}</Link></div>
        </DialogContent>
    </Dialog>
  );
}
