// Hourly cron: sends shipment reminders, flags late shipments, auto-cancels
// orders that are >72h past the shipping deadline.
import { createFileRoute } from "@tanstack/react-router";
import { monitorScheduledJob } from "@/lib/scheduledJobMonitor.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireCronSecret } from "@/lib/cron-auth.server";

export const Route = createFileRoute("/api/public/hooks/shipping-reminders")({
  server: {
    handlers: {
      POST: monitorScheduledJob("shipping-reminders", async ({ request }) => {
        const unauthorized = requireCronSecret(request);
        if (unauthorized) return unauthorized;
        const now = new Date();
        const out = { reminders_sent: 0, late_flagged: 0, auto_cancelled: 0, errors: [] as string[] };

        // Find orders still in pending_shipment/label_created with shipping_due_at set
        const { data: orders, error } = await supabaseAdmin
          .from("orders")
          .select("id, seller_id, buyer_id, title, shipping_due_at, is_late_shipment, ship_reminder_count, last_ship_reminder_at, shipping_status, paid_at, first_scan_at")
          .in("shipping_status", ["pending_shipment", "label_created"])
          .eq("payment_status", "paid")
          .not("shipping_due_at", "is", null)
          // An order this job already cancelled must never be picked up again.
          .or("status.is.null,status.neq.cancelled")
          .limit(500);
        if (error) {
          console.error("[shipping-reminders] query failed", error);
          return new Response(JSON.stringify({ error: error.message }), { status: 500 });
        }

        // Local Pickup orders follow pickup appointment and no-show rules, never shipping deadlines or penalties.
        const ids = (orders ?? []).map((o) => o.id);
        const pickupIds = new Set<string>();
        if (ids.length) {
          const { data: pk, error: pkError } = await supabaseAdmin.from("order_pickup_details").select("order_id").in("order_id", ids);
          if (pkError) { console.error("[shipping-reminders] pickup check failed", pkError.code); return new Response(JSON.stringify({ error: "pickup check failed" }), { status: 500 }); }
          for (const r of pk ?? []) pickupIds.add(String(r.order_id));
        }
        for (const o of (orders ?? []).filter((x) => !pickupIds.has(x.id))) {
          try {
            const due = new Date(o.shipping_due_at as string);
            const msToDue = due.getTime() - now.getTime();
            const hoursToDue = msToDue / 3_600_000;

            // 24h before due → reminder #1
            // At due → reminder #2
            // 24h past due → late flag + reminder #3
            // 72h past due → auto-cancel
            if (hoursToDue <= -72) {
              // Auto-cancel
              // Cancel only if it is not cancelled yet; the records and notices below
              // follow only when this run is the one that actually cancelled it.
              const { data: cancelledNow, error: cancelError } = await supabaseAdmin.from("orders").update({
                status: "cancelled",
                payout_eligible_at: null,
                shipping_status: "pending_shipment",
              } as any).eq("id", o.id).or("status.is.null,status.neq.cancelled").select("id");
              if (cancelError) throw new Error(cancelError.message);
              if (!cancelledNow || cancelledNow.length === 0) continue;
              // The cancellation is recorded on the order itself; the paid order still owed a refund becomes a staff
              // case in the sweep below. (A member cancellation request needs a requesting member, so none is written.)
              await supabaseAdmin.from("notifications").insert([
                { user_id: o.buyer_id, type: "order_cancelled", body: `Your order "${o.title}" was auto-cancelled because the seller did not ship in time. Our team will handle your refund.`, link: "/orders" },
                { user_id: o.seller_id, type: "order_cancelled", body: `Order "${o.title}" was auto-cancelled because it wasn't shipped within 72h past deadline. This counts as a late strike.`, link: "/store/manage/orders" },
              ] as any);
              await supabaseAdmin.from("fraud_flags").insert({
                user_id: o.seller_id,
                flag_type: "missed_shipping_deadline_auto_cancel",
                severity: "high",
                details: { order_id: o.id, hours_past_due: Math.abs(hoursToDue).toFixed(1) },
              } as any);
              out.auto_cancelled++;
              continue;
            }

            if (hoursToDue <= -24 && !o.is_late_shipment) {
              await supabaseAdmin.from("orders").update({ is_late_shipment: true } as any).eq("id", o.id);
              await supabaseAdmin.from("fraud_flags").insert({
                user_id: o.seller_id,
                flag_type: "late_shipment",
                severity: "medium",
                details: { order_id: o.id, hours_past_due: Math.abs(hoursToDue).toFixed(1) },
              } as any);
              out.late_flagged++;
            }

            // Reminder cadence — every 24h since last reminder, up to 3
            const lastReminder = o.last_ship_reminder_at ? new Date(o.last_ship_reminder_at as string).getTime() : 0;
            const hoursSinceLast = (now.getTime() - lastReminder) / 3_600_000;
            const shouldRemind =
              (hoursToDue <= 24 && hoursToDue > 0 && (o.ship_reminder_count ?? 0) === 0) ||
              (hoursToDue <= 0 && (o.ship_reminder_count ?? 0) < 3 && hoursSinceLast >= 24);

            if (shouldRemind) {
              const overdue = hoursToDue <= 0;
              // "shipping" is a notice kind the database accepts; the earlier kinds were refused, so no reminder arrived.
              const { error: noticeError } = await supabaseAdmin.from("notifications").insert({
                user_id: o.seller_id,
                type: "shipping",
                body: overdue
                  ? `⚠️ Order "${o.title}" is overdue. Ship now to avoid auto-cancellation and account holds.`
                  : `Reminder: order "${o.title}" must ship within 24h.`,
                link: "/store/manage/orders",
              } as any);
              // A reminder that was not saved is not counted, so the next run tries again.
              if (noticeError) throw new Error(`reminder not saved: ${noticeError.message}`);
              await supabaseAdmin.from("orders").update({
                last_ship_reminder_at: now.toISOString(),
                ship_reminder_count: (o.ship_reminder_count ?? 0) + 1,
              } as any).eq("id", o.id);
              out.reminders_sent++;
            }
          } catch (e: any) {
            out.errors.push(`${o.id}: ${e.message ?? String(e)}`);
          }
        }

        // Staff cases: an order past its own ship-by time, or cancelled after payment without a refund, is opened once
        // and closed when it ships, is cancelled, is refunded or gets a later ship-by time. The step exists only once
        // the Owner has approved its database change; until then it is skipped without an error.
        let staff_cases: unknown = null;
        try {
          const r = await (supabaseAdmin as any).rpc("order_exceptions_sweep");
          if (r.error) { if (r.error.code !== "PGRST202") out.errors.push(`staff cases: ${r.error.message}`); }
          else staff_cases = r.data;
        } catch (e: any) { out.errors.push(`staff cases: ${e?.message ?? String(e)}`); }
        // Phone alerts for the cases just opened (and any help request still waiting), each taken once.
        let staff_alerts: unknown = null;
        try { staff_alerts = await (await import("@/lib/staffCaseAlerts.server")).deliverStaffCaseAlertsNow(); }
        catch (e: any) { out.errors.push(`staff alerts: ${e?.message ?? String(e)}`); }

        // Label refunds waiting on the carrier: a label cost only comes back once the carrier confirms.
        let label_refunds: unknown = null;
        try { const [{ syncPendingLabelRefunds }, { getShippoRefund }] = await Promise.all([import("@/lib/shippingMargin.server"), import("@/lib/shippoClient.server")]); label_refunds = await syncPendingLabelRefunds(supabaseAdmin as any, getShippoRefund); }
        catch (e: any) { out.errors.push(`label refunds: ${e?.message ?? String(e)}`); }

        return new Response(JSON.stringify({ ok: true, ...out, staff_cases, staff_alerts, label_refunds }), {
          status: 200, headers: { "Content-Type": "application/json" },
        });
      }),
    },
  },
});
