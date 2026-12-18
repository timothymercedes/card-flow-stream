// Nightly financial reconciliation — pg_cron hits this endpoint.
import { createFileRoute } from "@tanstack/react-router";
import { monitorScheduledJob } from "@/lib/scheduledJobMonitor.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireCronSecret } from "@/lib/cron-auth.server";

export const Route = createFileRoute("/api/public/hooks/financial-reconciliation")({
  server: {
    handlers: {
      POST: monitorScheduledJob("financial-reconciliation", async ({ request }) => {
        const unauthorized = requireCronSecret(request);
        if (unauthorized) return unauthorized;
        const { data, error } = await supabaseAdmin.rpc(
          "run_financial_reconciliation" as any,
          { _since: new Date(Date.now() - 7 * 86400000).toISOString() },
        );
        if (error) {
          console.error("[financial-reconciliation] failed", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
        const row = Array.isArray(data) ? data[0] : data;
        // Sent seller credits against what their week earns now (refund or dispute after the credit). Off where sending is off.
        let credits: unknown = { enabled: false };
        try {
          const { creditSenderHere, reconcileSentCredits } = await import("@/lib/sellerCreditFunding.server");
          const deps = await creditSenderHere("nightly-reconciliation");
          if (deps) credits = await reconcileSentCredits(deps);
        } catch (e) { console.error("[financial-reconciliation] credit check failed", e); credits = { error: true }; }
        // Founder Program daily pass: does nothing while earnings are off, and a failure never fails the reconciliation.
        const founders = process.env["FOUNDER_PROGRAM_RELEASED"] === "true"
          ? await supabaseAdmin.rpc("founder_daily_reconcile" as any).then((r: any) => (r.error ? { ran: false, error: true } : r.data), () => ({ ran: false, error: true }))
          : { ran: false };
        if ((founders as any)?.error) console.error("[financial-reconciliation] founder program pass failed");
        // Owner notice when a state nears the registration threshold the Owner recorded. Reads only; a failure never fails the reconciliation.
        let taxThresholds: unknown = { error: true };
        try {
          const { sendTaxNexusAlerts } = await import("@/lib/tax/taxRegisterSync.server");
          taxThresholds = await sendTaxNexusAlerts(supabaseAdmin);
        } catch (e) { console.error("[financial-reconciliation] tax threshold check failed", e); }
        return new Response(JSON.stringify({ ok: true, summary: row, credits, founders: { ran: (founders as any)?.ran === true }, taxThresholds }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    },
  },
});
