import { createFileRoute, Link } from "@tanstack/react-router";
import { Gem } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { FounderPanel } from "@/components/founders/FounderPanel";
import { useAuth } from "@/hooks/useAuth";

export const Route = createFileRoute("/founders/")({
  component: FounderDashboard,
  head: () => ({ meta: [
    { title: "My Founder Dashboard — PullBid Live" }, { name: "description", content: "Your personal Founder dashboard: badge, referral link, referrals, earnings and agreement." },
    { property: "og:title", content: "My Founder Dashboard — PullBid Live" }, { property: "og:description", content: "Your personal PullBid Live Founder dashboard." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
});
function FounderDashboard() {
  const { user, loading } = useAuth();
  return <AppShell><section className="mx-auto max-w-5xl space-y-5 px-4 py-6">
    <h1 className="flex items-center gap-2 text-2xl font-black"><Gem className="h-6 w-6 text-primary" />My Founder Dashboard</h1>
    {loading ? <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p> : user ? <FounderPanel userId={user.id} standalone /> : (
      <div className="space-y-3 rounded-2xl border border-border bg-card/60 p-4">
        <p className="text-sm text-muted-foreground">Sign in to see your Founder dashboard.</p>
        <div className="flex flex-wrap gap-2"><Button asChild><Link to="/auth" search={{ returnTo: "/founders", mode: "signin" } as never}>Sign in</Link></Button><Button asChild variant="outline"><Link to="/founders/join">About the Founder Program</Link></Button></div>
      </div>
    )}
  </section></AppShell>;
}
