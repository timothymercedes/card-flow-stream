import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, LayoutGrid, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { PageTitle } from "@/components/PageKit";
import { useAuth } from "@/hooks/useAuth";
import { useHomeLayout } from "@/hooks/useHomeLayout";
import { DEFAULT_HOME_LAYOUT, HOME_SECTION_LABEL, moveHomeSection, setHomeSectionHidden } from "@/lib/homeLayout";

export const Route = createFileRoute("/appearance")({
  component: Appearance,
  head: () => ({ meta: [
    { title: "Appearance & Layout — PullBid Live" },
    { name: "description", content: "Choose which sections your PullBid Live Home shows and the order they appear in." },
    { property: "og:title", content: "Appearance & Layout — PullBid Live" },
    { property: "og:description", content: "Reorder and hide the sections on your PullBid Live Home." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
});

function Appearance() {
  const { user, loading } = useAuth();
  const { layout, save } = useHomeLayout(user?.id);
  return (
    <AppShell>
      <div className="mx-auto w-full max-w-2xl px-4 py-5">
        <header className="pb-hero mb-4 p-4 sm:p-5">
          <PageTitle icon={LayoutGrid} tone="primary" title={<>Appearance &amp; Layout</>} subtitle={<>Choose what your Home shows and in what order.</>} />
        </header>
        {!user ? (
          <div className="pb-panel p-5 text-center text-sm">
            <p className="text-muted-foreground">{loading ? "Loading…" : "Sign in to customize your Home."}</p>
            {!loading && <Button asChild size="sm" className="mt-3"><Link to="/auth" search={{ returnTo: "/appearance" }}>Sign in</Link></Button>}
          </div>
        ) : (
          <section aria-labelledby="home-sections" className="pb-panel p-4 sm:p-5">
            <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
              <div className="min-w-0">
                <h2 id="home-sections" className="text-base font-bold">Home sections</h2>
                <p className="text-xs text-muted-foreground">Move a section up or down, or switch it off. A section with nothing to show stays out of the way by itself.</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => { save(DEFAULT_HOME_LAYOUT); toast.success("Default layout restored"); }}><RotateCcw className="h-4 w-4" /> Restore Default Layout</Button>
            </div>
            <ol className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70 bg-card">
              {layout.order.map((key, index) => {
                const label = HOME_SECTION_LABEL[key];
                const hidden = layout.hidden.includes(key);
                return (
                  <li key={key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className={`truncate text-sm font-semibold ${hidden ? "text-muted-foreground" : ""}`}>{index + 1}. {label}</p>
                      <p className="text-xs text-muted-foreground">{hidden ? "Hidden" : "Shown on Home"}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button variant="ghost" size="icon" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => save(moveHomeSection(layout, key, -1))}><ArrowUp className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" aria-label={`Move ${label} down`} disabled={index === layout.order.length - 1} onClick={() => save(moveHomeSection(layout, key, 1))}><ArrowDown className="h-4 w-4" /></Button>
                      <Switch aria-label={`Show ${label} on Home`} checked={!hidden} onCheckedChange={(on) => save(setHomeSectionHidden(layout, key, !on))} />
                    </div>
                  </li>
                );
              })}
            </ol>
            <p className="mt-3 text-xs text-muted-foreground">Your choices are saved on this device for now. Saving them to your account so they follow you to your other devices, and choosing your own navigation shortcuts, are coming to this page.</p>
            <Button asChild variant="link" size="sm" className="mt-1 px-0"><Link to="/">Back to Home</Link></Button>
          </section>
        )}
      </div>
    </AppShell>
  );
}
