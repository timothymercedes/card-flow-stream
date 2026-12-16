import { createFileRoute, Link } from "@tanstack/react-router";
import { Landmark } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { FounderAccount } from "@/components/founders/FounderAccount";

export const Route = createFileRoute("/admin_/owner/founder-account")({
  component: Account,
  head: () => ({ meta: [
    { title: "PullBid Founder Account — PullBid Live" }, { name: "description", content: "Owner-only company savings from unearned founder shares, with every source." },
    { property: "og:title", content: "PullBid Founder Account — PullBid Live" }, { property: "og:description", content: "Owner-only company savings from unearned founder shares." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
});
function Account() {
  return <AppShell><section className="mx-auto max-w-7xl space-y-5 px-4 py-6">
    <Link to="/admin/owner/founders" className="text-sm text-primary">Founder Management Center</Link>
    <h1 className="flex items-center gap-2 text-2xl font-black"><Landmark className="h-6 w-6 text-primary" />PullBid Founder Account</h1>
    <p className="max-w-3xl text-sm text-muted-foreground">Confidential. Company-owned emergency savings made only of founder shares that were never earned. Kept apart from money owed to founders, seller reserves, taxes, customer credits and operating revenue.</p>
    <FounderAccount />
  </section></AppShell>;
}
