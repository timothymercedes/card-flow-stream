import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { LaunchPage } from "@/components/launch/LaunchPage";
import { LaunchCreative, type CreativeFormat } from "@/components/launch/LaunchCreative";
import { LAUNCH_CAMPAIGN, LAUNCH_COPY, launchPageVisible } from "@/lib/launchCampaign";
import { personalPreviewEnabled } from "@/lib/personalProfilePreview";

const FORMATS: readonly CreativeFormat[] = ["hero", "square", "story"];
const draft = LAUNCH_CAMPAIGN.status === "draft";

export const Route = createFileRoute("/app")({
  validateSearch: (search: Record<string, unknown>): { creative?: CreativeFormat } => {
    const c = FORMATS.find((f) => f === search["creative"]);
    return c ? { creative: c } : {};
  },
  component: Page,
  head: () => ({ meta: [
    { title: "PullBid Live app — coming to iOS and Android" },
    { name: "description", content: LAUNCH_COPY.email.preheader },
    { property: "og:title", content: "PullBid Live app — coming to iOS and Android" },
    { property: "og:description", content: LAUNCH_COPY.email.preheader },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
    ...(draft ? [{ name: "robots", content: "noindex, nofollow" }] : []),
  ] }),
});

function Page() {
  const { creative } = Route.useSearch();
  // A draft renders nothing on the server or on the public site; it appears only after the browser confirms a preview host.
  const [preview, setPreview] = useState(false);
  useEffect(() => { setPreview(personalPreviewEnabled(import.meta.env.DEV, window.location.hostname)); }, []);
  if (!launchPageVisible(LAUNCH_CAMPAIGN.status, preview)) {
    return <AppShell><p className="p-10 text-center text-muted-foreground">This page is not available yet.</p></AppShell>;
  }
  // Bare creative for exporting image files at exact size (review only).
  if (creative && preview) return <LaunchCreative format={creative} campaign={LAUNCH_CAMPAIGN} />;
  return <AppShell><LaunchPage campaign={LAUNCH_CAMPAIGN} review={draft && preview} /></AppShell>;
}
