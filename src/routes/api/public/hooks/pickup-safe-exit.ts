// Every minute: Safe Exit timers (code prompts 5 min before, reminders 5 min and staff alerts 15 min after the meeting ends).
// All timing lives in the database, so it keeps running when nobody has the app open; each step is recorded once.
import { createFileRoute } from "@tanstack/react-router";
import { monitorScheduledJob } from "@/lib/scheduledJobMonitor.server";
import { requireCronSecret } from "@/lib/cron-auth.server";

export const Route = createFileRoute("/api/public/hooks/pickup-safe-exit")({
  server: {
    handlers: {
      POST: monitorScheduledJob("pickup-safe-exit", async ({ request }) => {
        const unauthorized = requireCronSecret(request);
        if (unauthorized) return unauthorized;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.rpc("safe_exit_tick");
        if (error) { console.error("[pickup-safe-exit]", error.code, error.message); return Response.json({ ok: false, retryNextRun: true }); }
        // Same tick: delete Local Pickup safety selfies past their 30 days (held ones stay).
        const { purgeExpiredSelfies } = await import("@/lib/pickupSelfie.server");
        const selfies = await purgeExpiredSelfies(supabaseAdmin).catch(() => ({ deleted: 0, kept: 0 }));
        // Same tick: settle any Local Pickup payment whose signed notice did not arrive (read back from the card processor).
        let payments: object = { checked: 0 }, idChecks: object = { checked: 0 };
        try {
          // The payment account of this address only: real on the published site, test on the separate test backend.
          const [{ pickupCheckoutStatus, pickupSettleOpen }, { recoverPickupPayments }, { createStripeClient }] = await Promise.all([import("@/lib/pickupRelease.server"), import("@/lib/pickupCheckout.server"), import("@/lib/paymentClients.server")]);
          const here = await pickupCheckoutStatus(supabaseAdmin as never);
          if (here.environment && await pickupSettleOpen(here.environment)) {
            const stripe = createStripeClient(here.environment);
            payments = await recoverPickupPayments(supabaseAdmin, stripe, here.environment);
            // Same tick: record ID check results for members who did not come back to the page.
            const { recoverIdentityChecks } = await import("@/lib/pickupIdentity.server");
            idChecks = await recoverIdentityChecks(supabaseAdmin, stripe as never, here.environment);
          }
        } catch (e) { console.error("[pickup-safe-exit] payment recovery", (e as Error).message); }
        return Response.json({ ok: true, ...(data as object), selfies, payments, idChecks });
      }),
    },
  },
});
