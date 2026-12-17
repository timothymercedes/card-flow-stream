import { AccountSyncNote } from "@/components/AccountSyncNote";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Pin, PinOff } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { PageTitle } from "@/components/PageKit";
import { useAuth } from "@/hooks/useAuth";
import { useNavLayout } from "@/hooks/useNavLayout";
import { moreMenuGroups } from "@/lib/navConfig";
import { usePbStoreOpen } from "@/hooks/usePbStoreOpen";
import { MAX_PINS, pinnableItems, pinnedItems, togglePin } from "@/lib/navLayout";
import { tx, useTxLanguage } from "@/lib/phase2Text";

export const Route = createFileRoute("/pinned")({
  component: PinnedFavorites,
  head: () => ({ meta: [
    { title: "Pinned Favorites — PullBid Live" },
    { name: "description", content: "Keep the PullBid Live pages you use most at the top of your More menu." },
    { property: "og:title", content: "Pinned Favorites — PullBid Live" },
    { property: "og:description", content: "Pin the PullBid Live pages you open most." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
});

function PinnedFavorites() {
  useTxLanguage();
  const { user, profile, loading } = useAuth();
  const { layout, save } = useNavLayout(user?.id);
  const p = profile as { username?: string | null; seller_status?: string } | null;
  const pbStoreOpen = usePbStoreOpen();
  const groups = moreMenuGroups({ signedIn: !!user, username: p?.username, isSeller: p?.seller_status === "approved", pbStoreOpen });
  const pins = pinnedItems(layout, groups);
  const choices = pinnableItems(groups);

  function toggle(key: string, label: string) {
    const r = togglePin(layout, key);
    if (r.full) { toast.error(tx("You can pin up to {{count}} pages. Unpin one first.", { count: MAX_PINS })); return; }
    save(r.layout);
    toast.success(r.layout.pins.includes(key) ? tx("{{label}} pinned", { label: tx(label) }) : tx("{{label}} unpinned", { label: tx(label) }));
  }

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-2xl space-y-4 px-4 py-5">
        <header className="pb-hero p-4 sm:p-5">
          <PageTitle icon={Pin} tone="primary" title={<>{tx("Pinned Favorites")}</>} subtitle={<>{tx("The pages you use most, kept at the top of your More menu.")}</>} />
        </header>
        {!user ? (
          <div className="pb-panel p-5 text-center text-sm">
            <p className="text-muted-foreground">{loading ? tx("Loading…") : tx("Sign in to pin your favorite pages.")}</p>
            {!loading && <Button asChild size="sm" className="mt-3"><Link to="/auth" search={{ returnTo: "/pinned" }}>{tx("Sign in")}</Link></Button>}
          </div>
        ) : (
          <>
            <section aria-labelledby="your-pins" className="pb-panel p-4 sm:p-5">
              <h2 id="your-pins" className="text-base font-bold">{tx("Your pins")}</h2>
              {pins.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">{tx("Nothing pinned yet. Pin a page below and it appears here and at the top of More.")}</p>
              ) : (
                <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="pinned-list">
                  {pins.map((i) => (
                    <li key={i.key}><Link to={i.to} className="pb-card flex min-h-12 items-center gap-2 p-3 text-sm font-semibold"><Pin className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" /><span className="min-w-0 truncate">{tx(i.label)}</span></Link></li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-labelledby="choose-pins" className="pb-panel p-4 sm:p-5">
              <h2 id="choose-pins" className="text-base font-bold">{tx("Choose pages to pin")}</h2>
              <p className="text-xs text-muted-foreground">{tx("{{count}} of {{max}} pinned.", { count: pins.length, max: MAX_PINS })}</p>
              <ul className="mt-3 divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70 bg-card">
                {choices.map((i) => {
                  const on = layout.pins.includes(i.key);
                  return (
                    <li key={i.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-2">
                      <Link to={i.to} className="min-w-0 truncate text-sm font-medium underline-offset-2 hover:underline">{tx(i.label)}</Link>
                      <Button type="button" size="sm" variant={on ? "secondary" : "outline"} aria-pressed={on} aria-label={on ? tx("Unpin {{label}}", { label: tx(i.label) }) : tx("Pin {{label}}", { label: tx(i.label) })} onClick={() => toggle(i.key, i.label)}>
                        {on ? <><PinOff className="h-4 w-4" /> {tx("Unpin")}</> : <><Pin className="h-4 w-4" /> {tx("Pin")}</>}
                      </Button>
                    </li>
                  );
                })}
              </ul>
              <AccountSyncNote what="Your pins are" className="mt-3 text-xs text-muted-foreground" />
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
