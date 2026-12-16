import { createFileRoute, Link } from "@tanstack/react-router";
import { Gem } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { EarlyMemberDirectory } from "@/components/admin/EarlyMemberDirectory";

export const Route = createFileRoute("/admin_/owner/early-members")({
  component: EarlyMembers,
  head: () => ({ meta: [
    { title: "Early Member Collection — PullBid Live" }, { name: "description", content: "Owner-only, read-only directory of Early Member badges and their assignment history." },
    { property: "og:title", content: "Early Member Collection — PullBid Live" }, { property: "og:description", content: "Owner-only Early Member directory." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
});
function EarlyMembers() {
  return <AppShell><section className="mx-auto max-w-7xl space-y-5 px-4 py-6">
    <Link to="/admin" className="text-sm text-primary">Owner Portal</Link>
    <h1 className="flex items-center gap-2 text-2xl font-black"><Gem className="h-6 w-6 text-primary" />Early Member Collection</h1>
    <p className="max-w-3xl text-sm text-muted-foreground">Permanent recognition badges for the first 1,000 members: Original 50, Pioneer 100, Elite 200, First 500 and First 1,000. Recognition only, with no financial benefit.</p>
    <EarlyMemberDirectory />
  </section></AppShell>;
}
