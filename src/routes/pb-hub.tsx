import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/AppShell";
import { PbHubComingSoon } from "@/components/PbHubComingSoon";

// PB Hub is its own division, separate from PB Store (the company trading card store at /shop). Its tab stays
// visible to every member and opens this page until the Owner launches it in Phase 2.
export const Route = createFileRoute("/pb-hub")({
  head: () => ({ meta: [
    { title: "PB Hub — Coming Soon | PullBid Live" },
    { name: "description", content: "Something Big Is Coming. PB Hub is under construction and opens in Phase 2 of PullBid Live." },
    { property: "og:title", content: "PB Hub — Coming Soon" },
    { property: "og:description", content: "PB Hub is under construction. Stay tuned for our official grand opening!" },
    { property: "og:type", content: "website" },
    { property: "og:url", content: "https://pullbidlive.com/pb-hub" },
    { name: "twitter:card", content: "summary_large_image" },
  ], links: [{ rel: "canonical", href: "https://pullbidlive.com/pb-hub" }] }),
  component: () => <AppShell><PbHubComingSoon /></AppShell>,
});
