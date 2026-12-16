import { createFileRoute, Link } from "@tanstack/react-router";
import { Paintbrush } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StaffCodeGate } from "@/components/security/StaffCodeGate";
import { SiteEditor } from "@/components/site/SiteEditor";

// Customize PullBid Live: Owner only. The screen asks for the personal staff code, and the server and the database
// check the Owner again on every read and every change.
export const Route = createFileRoute("/customize")({
  component: Customize,
  head: () => ({ meta: [
    { title: "Customize PullBid Live — Owner" }, { name: "description", content: "Owner-only editor for the PullBid Live website header, footer and company pages." },
    { property: "og:title", content: "Customize PullBid Live — Owner" }, { property: "og:description", content: "Owner-only website editor." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex,nofollow" },
  ] }),
});
function Customize() {
  return <AppShell><section className="mx-auto w-full max-w-7xl space-y-4 px-4 py-6">
    <Link to="/admin" className="text-sm text-primary">Owner Portal</Link>
    <h1 className="flex items-center gap-2 text-2xl font-black"><Paintbrush className="h-6 w-6 text-gold" aria-hidden="true" />Customize PullBid Live</h1>
    <p className="max-w-3xl text-sm text-muted-foreground">The website's header, footer, company pages, announcement and contact details. Nothing changes for visitors until you choose Publish Changes.</p>
    <StaffCodeGate><SiteEditor /></StaffCodeGate>
  </section></AppShell>;
}
