import { createFileRoute } from "@tanstack/react-router";
import { Gem } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { FounderJoin } from "@/components/founders/FounderJoin";

export const Route = createFileRoute("/founders/join")({
  component: FoundersJoin,
  head: () => ({ meta: [
    { title: "Join the Founder Program — PullBid Live" }, { name: "description", content: "Apply to become a PullBid Live Founder. Every application is reviewed and approved by the Owner." },
    { property: "og:title", content: "Join the Founder Program — PullBid Live" }, { property: "og:description", content: "Apply to become a PullBid Live Founder: a Founder badge, a personal referral link and a private dashboard." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
});
function FoundersJoin() {
  return <AppShell><section className="mx-auto max-w-3xl space-y-5 px-4 py-6">
    <h1 className="flex items-center gap-2 text-2xl font-black"><Gem className="h-6 w-6 text-primary" />PullBid Live Founder Program</h1>
    <p className="text-sm text-muted-foreground">Apply to become a Founder. The Owner reviews every application personally.</p>
    <FounderJoin />
  </section></AppShell>;
}
