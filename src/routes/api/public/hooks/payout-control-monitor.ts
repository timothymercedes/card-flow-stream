// Payout control monitor: reads every seller payment account at the provider and records drift and bank payouts
// PullBid Live did not request. Read-only at the provider. Not scheduled until the Owner releases it.
import { createFileRoute } from "@tanstack/react-router";
import { monitorScheduledJob } from "@/lib/scheduledJobMonitor.server";
import { requireCronSecret } from "@/lib/cron-auth.server";

export const Route = createFileRoute("/api/public/hooks/payout-control-monitor")({
  server: {
    handlers: {
      POST: monitorScheduledJob("payout-control-monitor", async ({ request }) => {
        const unauthorized = requireCronSecret(request);
        if (unauthorized) return unauthorized;
        const { controlHere, runPayoutControlMonitor } = await import("@/lib/payoutControl.server");
        const deps = await controlHere();
        if (!deps) return Response.json({ ok: true, monitor: "off" });
        try { return Response.json({ ok: true, monitor: "on", mode: deps.mode, ...(await runPayoutControlMonitor(deps)) }); }
        catch (e) { console.error("[payout-control] monitor failed", (e as Error).message); return Response.json({ ok: false, monitor: "failed" }, { status: 500 }); }
      }),
    },
  },
});
