// Every 5 minutes: re-reads the carrier's history for parcels still on their way and records any scan the signed
// webhook missed. Same claim as the webhook, so a scan is recorded, notified and counted for the payout wait once.
import { createFileRoute } from "@tanstack/react-router";
import { monitorScheduledJob } from "@/lib/scheduledJobMonitor.server";
import { requireCronSecret } from "@/lib/cron-auth.server";

export const Route = createFileRoute("/api/public/hooks/live-tracking-sync")({
  server: {
    handlers: {
      POST: monitorScheduledJob("live-tracking-sync", async ({ request }) => {
        const unauthorized = requireCronSecret(request);
        if (unauthorized) return unauthorized;
        const [{ supabaseAdmin }, { runTrackingRecovery }, { recoverOrderReturnTracking }] = await Promise.all([import("@/integrations/supabase/client.server"), import("@/lib/trackingRecovery.server"), import("@/lib/orderReturnTracking.server")]);
        try {
          const result = await runTrackingRecovery(supabaseAdmin, process.env);
          const returns = await recoverOrderReturnTracking(supabaseAdmin, process.env);
          return Response.json({ ...result, returns, ok: result.ok && returns.ok });
        } catch (e) {
          console.error("[live-tracking-sync]", e instanceof Error ? e.name : "error");
          return Response.json({ ok: false, retryNextRun: true });
        }
      }),
    },
  },
});
