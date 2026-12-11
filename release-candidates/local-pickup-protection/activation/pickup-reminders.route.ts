// NOT part of the app yet. At activation, copy to src/routes/api/public/hooks/pickup-reminders.ts, add "pickup-reminders": 10
// to EXPECTED_INTERVAL_MINUTES (src/lib/scheduledJobHealth.ts), add "pickup-reminders" to ENDPOINTS in
// src/test/cronEndpointsAuth.test.ts, and create the 10-minute schedule. Kept out of the app until then so the
// scheduled-job page does not report a job that was never meant to run.
import { createFileRoute } from "@tanstack/react-router";
import { monitorScheduledJob } from "@/lib/scheduledJobMonitor.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireCronSecret } from "@/lib/cron-auth.server";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export const Route = createFileRoute("/api/public/hooks/pickup-reminders" as never)({
  server: {
    handlers: {
      POST: monitorScheduledJob("pickup-reminders", async ({ request }) => {
        const unauthorized = requireCronSecret(request);
        if (unauthorized) return unauthorized;
        // Both steps claim each notice before sending it, so a repeated or overlapping run sends nothing twice.
        const reminders = await supabaseAdmin.rpc("pickup_send_due_reminders" as any);
        const sweep = await supabaseAdmin.rpc("pickup_sweep_overdue" as any);
        // Safety check-ins 10, 20 and 30 minutes after both people arrived (server time; asking again sends nothing twice).
        // The pickup page asks for these too while it is open; this run reaches people whose page is closed, so for
        // on-time notices the schedule should run every 2 minutes at activation (the Owner decides the frequency).
        const safety = await supabaseAdmin.rpc("pickup_safety_prompts_due" as any);
        if (safety.error && safety.error.code !== "PGRST202") console.error("[pickup-reminders] safety check-ins", safety.error.message);
        // The one-time seller verification fee is recorded as an amount owed once shipped sales reach the threshold (never twice, never up front).
        const fees = await supabaseAdmin.rpc("pickup_assess_seller_fees_due" as any);
        if (fees.error && fees.error.code !== "PGRST202") console.error("[pickup-reminders] seller fees", fees.error.message);
        // Shipping shortfalls whose dispute time has passed join Amounts Owed (shipping-shortfall-recovery; absent or off = nothing happens).
        const shipping = await supabaseAdmin.rpc("shipping_shortfall_debts_due" as any);
        if (shipping.error && shipping.error.code !== "PGRST202") console.error("[pickup-reminders] shipping shortfalls", shipping.error.message);
        // The earnings release: available earnings go to amounts owed first, amounts a seller may still dispute for shipping are
        // kept back (not deducted), and amounts held or recovered above what is owed go back to available earnings.
        // It runs after the shipping step above so it works from the amounts that step just confirmed.
        const debts = await supabaseAdmin.rpc("pickup_recover_debts_due" as any);
        if (reminders.error || sweep.error || debts.error) {
          console.error("[pickup-reminders] failed", reminders.error?.message, sweep.error?.message, debts.error?.message);
          return json({ error: "pickup reminders failed" }, 500);
        }
        return json({ ok: true, reminders: reminders.data, sweep: sweep.data, debts: debts.data, safety: safety.data ?? null, sellerFees: fees.data ?? null, shipping: shipping.data ?? null });
      }),
    },
  },
});
