// PB Bazaar automatic supplier fulfillment: takes paid orders, places and pays the supplier order, follows tracking.
// Not scheduled until the Owner approves it; until the database change is applied and the Owner switches it on it
// answers "not running" and touches nothing. When it is scheduled, add it to EXPECTED_INTERVAL_MINUTES.
import { createFileRoute } from "@tanstack/react-router";
import { requireCronSecret } from "@/lib/cron-auth.server";
import { monitorScheduledJob } from "@/lib/scheduledJobMonitor.server";

export const Route = createFileRoute("/api/public/hooks/bazaar-auto-fulfill")({
  server: {
    handlers: {
      POST: monitorScheduledJob("bazaar-auto-fulfill", async ({ request }) => {
        const unauthorized = requireCronSecret(request);
        if (unauthorized) return unauthorized;
        try {
          const { runBazaarAutoFulfillment } = await import("@/lib/bazaarAutoFulfill.server");
          return Response.json({ ok: true, ...(await runBazaarAutoFulfillment()) });
        } catch (e) {
          console.error("[bazaar-auto-fulfill] failed", (e as Error).message);
          return Response.json({ ok: false, error: "automatic fulfillment run failed" }, { status: 500 });
        }
      }),
    },
  },
});
