import { AutoLoadMore } from "@/components/AutoLoadMore";
import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Bell, BellRing, Check, ChevronDown, ChevronUp, Settings2, ShieldCheck, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { DoNotDisturbCard } from "@/components/DoNotDisturbCard";
import { NotificationSettings } from "@/components/NotificationSettings";
import { PageTitle, TimeAgo } from "@/components/PageKit";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useNotifications } from "@/hooks/useNotifications";
import { usePersonalProfileLinks } from "@/hooks/usePersonalProfileLinks";
import { filterNotices, groupNotices, isNoticeTab, NOTICE_TABS, noticeCategory, type NoticeGroup, type NoticeTab } from "@/lib/notificationCenter";
import { socialNotificationLink } from "@/lib/personalProfileLinks";
import { noticeTarget } from "@/lib/notificationLinks";
import { memberErrorText, tx, useTxLanguage } from "@/lib/phase2Text";

export const Route = createFileRoute("/notifications")({
  validateSearch: (search: Record<string, unknown>): { tab?: NoticeTab } => isNoticeTab(search.tab) ? { tab: search.tab } : {},
  head: () => ({ meta: [
    { title: "Notification Center — PullBid Live" },
    { name: "description", content: "Manage your PullBid Live social, order, Live, offer, trade, Vault and account notices in one place." },
    { property: "og:title", content: "Notification Center — PullBid Live" },
    { property: "og:description", content: "Read and organize your PullBid Live activity and account notices." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
  component: NotificationCenterPage,
});

function NotificationCenterPage() {
  useTxLanguage();
  const { user, loading: authLoading } = useAuth();
  const { tab = "all" } = Route.useSearch();
  const navigate = useNavigate();
  const personalLinks = usePersonalProfileLinks();
  const { items, unreadCount, loading, loadingMore, hasMore, error, reload, loadMore, markRead, markAllRead, clearNotices, clearAll } = useNotifications();
  const [confirmClear, setConfirmClear] = useState(false);
  const [preferences, setPreferences] = useState(false);
  const [busy, setBusy] = useState(false);
  const [prefsVersion, setPrefsVersion] = useState(0);
  const visible = filterNotices(items, tab);
  const groups = groupNotices(visible);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try { await action(); } catch (cause) { toast.error(memberErrorText(cause)); }
    finally { setBusy(false); }
  }

  return (
    <AppShell>
      <main className="mx-auto w-full max-w-4xl px-4 py-5 sm:py-7">
        <header className="pb-hero flex flex-wrap items-start justify-between gap-4 p-4 sm:p-5">
          <PageTitle icon={Bell} tone="primary" title={tx("Notification Center")} subtitle={tx("Social, shopping, Live and account activity — organized in one place.")}>
            <p className="mt-2 text-xs font-semibold text-muted-foreground" aria-live="polite">{loading || error ? "—" : tx("{{count}} unread", { count: unreadCount })}</p>
          </PageTitle>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setPreferences((value) => !value)} aria-pressed={preferences}>
              <Settings2 className="mr-1.5 size-4" />{preferences ? tx("Back to notices") : tx("Preferences")}
            </Button>
            {!preferences && <Button size="sm" disabled={busy || loading || !!error || unreadCount === 0} onClick={() => void run(markAllRead)}>
              <Check className="mr-1.5 size-4" />{tx("Mark All as Read")}
            </Button>}
            {!preferences && !confirmClear && <Button variant="outline" size="sm" disabled={busy || loading || !!error || items.length === 0} onClick={() => setConfirmClear(true)}>
              <Trash2 className="mr-1.5 size-4" />{tx("Clear All")}
            </Button>}
            {!preferences && confirmClear && <span role="group" aria-label={tx("Clear all notifications?")} className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-2 py-1 text-xs font-semibold">
              {tx("Clear all notifications?")}
              <Button size="sm" variant="destructive" disabled={busy} onClick={() => { setConfirmClear(false); void run(clearAll); }}>{tx("Clear All")}</Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmClear(false)}>{tx("Cancel")}</Button>
            </span>}
          </div>
        </header>

        {!user && !authLoading ? <section className="pb-panel mt-5 p-8 text-center">
          <BellRing className="mx-auto size-8 text-muted-foreground" />
          <h2 className="mt-3 text-lg font-bold">{tx("Sign in to see your notifications")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{tx("Your notices and delivery preferences stay private to your account.")}</p>
          <Button asChild className="mt-5"><Link to="/auth" search={{ returnTo: "/notifications" }}>{tx("Sign In")}</Link></Button>
        </section> : preferences && user ? <div className="mt-5 space-y-4">
          <DoNotDisturbCard userId={user.id} onChanged={() => setPrefsVersion((v) => v + 1)} />
          <NotificationSettings key={prefsVersion} />
          <section className="pb-panel flex flex-wrap items-center justify-between gap-3 p-4">
            <div><h2 className="text-sm font-bold">{tx("Personalized alerts")}</h2><p className="mt-1 text-xs text-muted-foreground">{tx("Choose the departments and interests used for relevant discovery.")}</p></div>
            <Button asChild variant="outline" size="sm"><Link to="/settings" search={{ section: "interests" }}>{tx("Manage interests")}</Link></Button>
          </section>
        </div> : user ? <>
          <nav aria-label={tx("Notification categories")} className="mt-5 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
            {NOTICE_TABS.map((entry) => {
              const count = entry.key === "unread" ? unreadCount : filterNotices(items, entry.key).length;
              return <Button key={entry.key} variant={tab === entry.key ? "default" : "secondary"} size="sm" aria-pressed={tab === entry.key}
                onClick={() => void navigate({ to: "/notifications", search: entry.key === "all" ? {} : { tab: entry.key } })}
                className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-bold ${tab === entry.key ? "bg-gold text-gold-foreground shadow-none hover:bg-gold/90" : "bg-muted text-muted-foreground hover:text-foreground"}`}>
                {tx(entry.label)}<span className={tab === entry.key ? "opacity-80" : "text-foreground/70"}>{loading || error ? "—" : count}</span>
              </Button>;
            })}
          </nav>

          <section className="mt-3 flex items-start gap-2 rounded-xl border border-border bg-card/60 px-3 py-2 text-[11px] text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
            <p>{tx("Clearing a notice only removes it from this list. Your orders, payments, disputes, security records and conversations are never deleted and stay in their own sections.")}</p>
          </section>

          <div className="mt-4" aria-live="polite">
            {error && <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 border border-destructive/40 p-4"><p className="text-sm font-semibold">{tx(error)}</p><Button variant="outline" disabled={loading || loadingMore} onClick={() => void reload()}>{tx("Retry")}</Button></div>}
            {loading ? <p role="status" className="pb-panel p-8 text-center text-sm text-muted-foreground">{tx("Loading your notifications…")}</p>
                : groups.length === 0 && !error ? <div className="pb-panel p-10 text-center"><Bell className="mx-auto size-8 text-muted-foreground" /><h2 className="mt-3 font-bold">{hasMore ? tx("No matching notices in the loaded history.") : tab === "unread" ? tx("You’re all caught up") : tx("No {{label}} notices", { label: tx(NOTICE_TABS.find((entry) => entry.key === tab)?.label ?? "") })}</h2><p className="mt-1 text-sm text-muted-foreground">{tx("New activity will appear here automatically.")}</p></div>
                  : <div className="space-y-2">{groups.map((group) => <NoticeCard key={group.key} group={group} personalLinks={personalLinks} disabled={busy}
                    onRead={(ids) => void run(() => markRead(ids))} onClear={(ids) => void run(() => clearNotices(ids))} />)}</div>}
            {hasMore && <div className="mt-5 flex flex-col items-center gap-2"><p className="text-xs text-muted-foreground">{tx("{{count}} loaded notices", { count: items.length })}</p><AutoLoadMore hasMore={hasMore} loading={loadingMore || loading} onLoad={() => loadMore()} label={tx("Loading older notices…")} /></div>}
          </div>
        </> : <p role="status" className="pb-panel mt-5 p-8 text-center text-sm text-muted-foreground">{tx("Opening your Notification Center…")}</p>}
      </main>
    </AppShell>
  );
}

function NoticeCard({ group, personalLinks, disabled, onRead, onClear }: {
  group: NoticeGroup;
  personalLinks: boolean;
  disabled: boolean;
  onRead: (ids: string[]) => void;
  onClear: (ids: string[]) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const latest = group.latest;
  const category = noticeCategory(latest);
  const target = noticeTarget(latest.type, socialNotificationLink(latest.type, latest.link, personalLinks));
  const hasUnread = group.unreadIds.length > 0;
  return <article className={`overflow-hidden rounded-xl border bg-card ${hasUnread ? "border-primary/45" : "border-border"}`} data-notification-category={category}>
    <div className="flex items-start gap-3 p-3 sm:p-4">
      <span className={`mt-1 size-2 shrink-0 rounded-full ${hasUnread ? "bg-primary" : "bg-transparent"}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
          <span>{tx(NOTICE_TABS.find((entry) => entry.key === category)?.label ?? "Account")}</span>
          <TimeAgo iso={latest.created_at} />
          {group.entries.length > 1 && <span className="rounded-full bg-muted px-2 py-0.5 text-foreground">{tx("{{count}} notices", { count: group.entries.length })}</span>}
        </div>
        {target ? <Link to={target.to as any} {...(target.hash ? { hash: target.hash } : {})} onClick={() => hasUnread && onRead(group.unreadIds)} className="mt-1 block text-sm font-medium leading-snug hover:text-primary">{latest.body}</Link>
          : <Button variant="ghost" disabled={disabled} onClick={() => hasUnread && onRead(group.unreadIds)} className="mt-1 h-auto whitespace-normal px-0 text-left text-sm font-medium leading-snug">{latest.body}</Button>}
        {group.entries.length > 1 && <Button variant="ghost" size="sm" onClick={() => setExpanded((value) => !value)} className="mt-2 h-auto px-0 text-xs font-semibold text-primary" aria-expanded={expanded}>
          {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}{expanded ? tx("Hide earlier notices") : tx("Show {{count}} earlier", { count: group.entries.length - 1 })}
        </Button>}
      </div>
      <div className="flex shrink-0 flex-col gap-1">
        {hasUnread && <Button variant="ghost" size="sm" disabled={disabled} onClick={() => onRead(group.unreadIds)} aria-label={group.entries.length > 1 ? tx("Mark grouped notices as read") : tx("Mark notification as read")}><Check className="size-4" /><span className="hidden sm:inline">{tx("Read")}</span></Button>}
        <Button variant="ghost" size="sm" disabled={disabled} onClick={() => onClear(group.entries.map((entry) => entry.id))} aria-label={group.entries.length > 1 ? tx("Dismiss grouped notices") : tx("Dismiss notification")}><X className="size-4" /></Button>
      </div>
    </div>
    {expanded && <ol className="border-t border-border bg-muted/20 px-4 py-1">{group.entries.slice(1).map((entry) => <li key={entry.id} className="flex items-start justify-between gap-3 border-b border-border/60 py-3 last:border-0">
      <div><p className="text-xs leading-snug">{entry.body}</p><TimeAgo iso={entry.created_at} className="mt-1 block text-[10px] text-muted-foreground" /></div>
      <div className="flex shrink-0 gap-1">
        {!entry.read && <Button variant="ghost" size="icon" disabled={disabled} onClick={() => onRead([entry.id])} aria-label={tx("Mark earlier notification as read")}><Check className="size-3.5" /></Button>}
        <Button variant="ghost" size="icon" disabled={disabled} onClick={() => onClear([entry.id])} aria-label={tx("Dismiss earlier notification")}><X className="size-3.5" /></Button>
      </div>
    </li>)}</ol>}
  </article>;
}
