// Seller tiers: hourly upkeep and personal notices. Not scheduled until the Owner activates the tiers; until then it
// answers "not active" and touches nothing. When it is scheduled, add it to EXPECTED_INTERVAL_MINUTES (60).
import { createFileRoute } from "@tanstack/react-router";
import { requireCronSecret } from "@/lib/cron-auth.server";
import { monitorScheduledJob } from "@/lib/scheduledJobMonitor.server";
import { runSellerTierReview, tierReviewDeps } from "@/lib/sellerTierNotices.server";

export const Route = createFileRoute("/api/public/hooks/seller-tier-review")({
  server: {
    handlers: {
      POST: monitorScheduledJob("seller-tier-review", async ({ request }) => {
        const unauthorized = requireCronSecret(request);
        if (unauthorized) return unauthorized;
        try {
          return Response.json({ ok: true, ...(await runSellerTierReview(tierReviewDeps())) });
        } catch (e) {
          console.error("[seller-tier-review] failed", (e as Error).message);
          return Response.json({ ok: false, error: "seller tier review failed" }, { status: 500 });
        }
      }),
    },
  },
});
