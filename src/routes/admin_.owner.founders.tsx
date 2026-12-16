import { createFileRoute, Link } from "@tanstack/react-router";
import { Gem } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { FounderCenter } from "@/components/founders/FounderCenter";

export const Route = createFileRoute("/admin_/owner/founders")({
  component: Founders,
  head: () => ({ meta: [
    { title: "Founder Program — PullBid Live" }, { name: "description", content: "Owner-only Founder Management Center: founders, referrals, earnings, agreements and reports." },
    { property: "og:title", content: "Founder Program — PullBid Live" }, { property: "og:description", content: "Owner-only Founder Management Center." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
});
function Founders() {
  return <AppShell><section className="mx-auto max-w-7xl space-y-5 px-4 py-6">
    <Link to="/admin/finance" className="text-sm text-primary">Owner finance</Link>
    <h1 className="flex items-center gap-2 text-2xl font-black"><Gem className="h-6 w-6 text-primary" />Founder Management Center</h1>
    <p className="max-w-3xl text-sm text-muted-foreground">Confidential. Applications, Founders and Legendary Founders, their referrals, what each sale earned or did not earn and why, agreements, cases and reports.</p>
    <FounderCenter />
  </section></AppShell>;
}
