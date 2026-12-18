// Seller withdrawal sender and daily reconciliation. Not scheduled until the Owner releases it; the sender itself
// also stays off unless its own switch is open, so calling this address only reconciles the records.
import { createFileRoute } from "@tanstack/react-router";
import { monitorScheduledJob } from "@/lib/scheduledJobMonitor.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireCronSecret } from "@/lib/cron-auth.server";

export const Route = createFileRoute("/api/public/hooks/withdrawal-sender")({
  server: {
    handlers: {
      POST: monitorScheduledJob("withdrawal-sender", async ({ request }) => {
        const unauthorized = requireCronSecret(request);
        if (unauthorized) return unauthorized;
        const { reconcileWithdrawalRecords, runDueWithdrawals, senderHere, sendingOpen } = await import("@/lib/withdrawalSender.server");
        let sent: Array<{ outcome: string }> = [];
        let sender: "on" | "off" = "off";
        try {
          const deps = await senderHere(`cron:${Date.now().toString(36)}`);
          if (deps) { sender = sendingOpen(deps) ? "on" : "off"; sent = await runDueWithdrawals(deps); }
        } catch (e) { console.error("[withdrawal-sender] run failed", (e as Error).message); }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const records = await reconcileWithdrawalRecords(supabaseAdmin as any).catch((e) => ({ clean: false, report: { error: (e as Error).message } }));
        const counts: Record<string, number> = {};
        for (const s of sent) counts[s.outcome] = (counts[s.outcome] ?? 0) + 1;
        return Response.json({ ok: true, sender, outcomes: counts, recordsClean: records.clean });
      }),
    },
  },
});
