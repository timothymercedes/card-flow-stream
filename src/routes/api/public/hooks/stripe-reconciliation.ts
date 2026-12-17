// Phase 6: Daily Stripe ↔ orders reconciliation. pg_cron hits this endpoint.
import { createFileRoute } from "@tanstack/react-router";
import { monitorScheduledJob } from "@/lib/scheduledJobMonitor.server";
import { reconcileStripeCharges } from "@/lib/stripe-reconcile.server";
import { requireCronSecret } from "@/lib/cron-auth.server";
import { reserveSyncDeps, syncProcessingReserve } from "@/lib/processingReserveSync.server";

export const Route = createFileRoute("/api/public/hooks/stripe-reconciliation")({
  server: {
    handlers: {
      POST: monitorScheduledJob("stripe-reconciliation", async ({ request }) => {
        const unauthorized = requireCronSecret(request);
        if (unauthorized) return unauthorized;
        try {
          const result = await reconcileStripeCharges({ sinceDays: 7, limit: 200 });
          // Processing Reserve record (accounting only). Its own failure never changes this job's answer.
          let reserve: unknown = null;
          try { reserve = await syncProcessingReserve(await reserveSyncDeps(), { sinceDays: 7, limit: 200 }); }
          catch (e) { console.error("[stripe-reconciliation] processing reserve record failed", (e as Error).message); }
          return new Response(JSON.stringify({ ok: true, ...result, reserve }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        } catch (e: any) {
          console.error("[stripe-reconciliation] failed", e);
          return new Response(JSON.stringify({ ok: false, error: String(e?.message ?? e) }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
      }),
    },
  },
});
