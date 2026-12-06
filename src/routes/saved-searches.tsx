// Manage saved Marketplace searches and their new-listing alerts (owner-only rows).
import { PageTitle } from "@/components/PageKit";
import { Search as HeroIcon } from "lucide-react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Bell, BellOff, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/saved-searches")({
  head: () => ({ meta: [
    { title: "Saved searches — PullBid Live" },
    { name: "description", content: "Manage your saved Marketplace searches and new-listing alerts on PullBid Live." },
    { property: "og:title", content: "Saved searches — PullBid Live" },
    { property: "og:description", content: "Get alerted when a matching item is listed on PullBid Live." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
  component: SavedSearches,
});

type Saved = { id: string; query: string; department: string | null; max_price: number | null; alerts_enabled: boolean; created_at: string };

function SavedSearches() {
  const { user, loading: authLoading } = useAuth() as { user: { id: string } | null; loading?: boolean };
  const [rows, setRows] = useState<Saved[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!user) return;
    let live = true;
    supabase.from("saved_searches").select("id, query, department, max_price, alerts_enabled, created_at")
      .eq("user_id", user.id).order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (!live) return;
        if (error) setFailed(true);
        else setRows((data ?? []) as Saved[]);
      });
    return () => { live = false; };
  }, [user]);

  async function toggle(row: Saved) {
    const next = !row.alerts_enabled;
    const { error } = await supabase.from("saved_searches").update({ alerts_enabled: next }).eq("id", row.id);
    if (error) { toast.error("Couldn't change alerts. Please try again."); return; }
    setRows((r) => (r ?? []).map((x) => (x.id === row.id ? { ...x, alerts_enabled: next } : x)));
    toast.success(next ? "Alerts turned on" : "Alerts turned off");
  }

  async function remove(row: Saved) {
    const { error } = await supabase.from("saved_searches").delete().eq("id", row.id);
    if (error) { toast.error("Couldn't remove this search. Please try again."); return; }
    setRows((r) => (r ?? []).filter((x) => x.id !== row.id));
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl space-y-4 px-4 py-5">
        <div className="pb-hero mb-4 p-4 sm:p-5"><PageTitle icon={HeroIcon} tone="primary" title={<>Saved searches</>} /></div>
        {!user && !authLoading && (
          <p className="pb-panel p-4 text-sm text-muted-foreground">
            <Link to="/auth" search={{ returnTo: "/saved-searches" }} className="font-bold text-primary">Sign in</Link> to see your saved searches.
          </p>
        )}
        {failed && <p role="alert" className="pb-panel p-4 text-sm text-destructive">Saved searches couldn't be loaded. Please try again.</p>}
        {user && rows?.length === 0 && (
          <p className="pb-panel p-4 text-sm text-muted-foreground">
            Nothing saved yet. Search the <Link to="/market" className="font-bold text-primary">Marketplace</Link> and press "Save search" to get alerts.
          </p>
        )}
        <ul className="space-y-2">
          {(rows ?? []).map((row) => {
            const department = row.department && row.department !== "all" ? row.department : undefined;
            return (
              <li key={row.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 pb-panel p-3 ring-1 ring-border/60">
                <Link to="/market" search={{ ...(row.query ? { q: row.query } : {}), ...(department ? { department } : {}), ...(row.max_price ? { filters: { max_price: String(row.max_price) } } : {}) }} className="min-w-0">
                  <p className="truncate text-sm font-bold">{row.query || "All items"}</p>
                  <p className="truncate text-[11px] capitalize text-muted-foreground">
                    {(department ?? "all departments").replaceAll("_", " ")}{row.max_price ? ` · up to $${Number(row.max_price).toFixed(2)}` : ""}
                  </p>
                </Link>
                <div className="flex shrink-0 items-center gap-1">
                  <button onClick={() => toggle(row)} aria-pressed={row.alerts_enabled} aria-label={row.alerts_enabled ? "Turn alerts off" : "Turn alerts on"}
                    className="rounded-full bg-muted p-2">{row.alerts_enabled ? <Bell className="h-4 w-4 text-primary" /> : <BellOff className="h-4 w-4 text-muted-foreground" />}</button>
                  <button onClick={() => remove(row)} aria-label="Remove saved search" className="rounded-full bg-muted p-2"><Trash2 className="h-4 w-4 text-destructive" /></button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </AppShell>
  );
}
