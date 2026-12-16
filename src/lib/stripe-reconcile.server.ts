// Phase 6: Stripe reconciliation core (server-only).
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getStripe } from "./paymentClients.server";
import { checkProcessingFee, stripeFeeCents } from "./stripeFeeCheck";

export type ReconcileResult = {
  scanned: number;
  checked: number;
  newAlerts: number;
  errors: number;
};

type OrderRow = {
  id: string;
  amount: number | null;
  refunded_amount: number | null;
  payment_status: string | null;
  stripe_charge_id: string | null;
  processing_fee_cents: number | null;
};

const TOLERANCE_CENTS = 2;

export async function reconcileStripeCharges(opts: {
  sinceDays: number;
  limit: number;
}): Promise<ReconcileResult> {
  const since = new Date(Date.now() - opts.sinceDays * 86400000).toISOString();
  const { data: orders, error } = await supabaseAdmin
    .from("orders")
    .select("id,amount,refunded_amount,payment_status,stripe_charge_id,processing_fee_cents")
    .not("stripe_charge_id", "is", null)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(opts.limit);
  if (error) throw new Error(error.message);

  const rows = (orders ?? []) as OrderRow[];
  let stripe: ReturnType<typeof getStripe>;
  try {
    stripe = getStripe();
  } catch (e: any) {
    console.warn("[stripe-reconcile] Stripe not configured:", e?.message);
    return { scanned: rows.length, checked: 0, newAlerts: 0, errors: 0 };
  }

  // One charge can pay for several orders; the fee is compared once per charge.
  const byCharge = new Map<string, OrderRow[]>();
  for (const o of rows) {
    if (!o.stripe_charge_id) continue;
    byCharge.set(o.stripe_charge_id, [...(byCharge.get(o.stripe_charge_id) ?? []), o]);
  }
  const feeChecked = new Set<string>();

  let checked = 0;
  let errors = 0;
  const alerts: any[] = [];

  for (const o of rows) {
    if (!o.stripe_charge_id) continue;
    try {
      const charge = await stripe.charges.retrieve(o.stripe_charge_id, {
        expand: ["balance_transaction"],
      });
      checked += 1;
      const localRefundCents = Math.round(Number(o.refunded_amount || 0) * 100);
      const stripeRefundCents = Number(charge.amount_refunded || 0);

      // 1. Charge not succeeded but we marked it paid
      if (o.payment_status === "paid" && charge.status !== "succeeded") {
        alerts.push({
          severity: "critical",
          kind: "stripe_charge_status_mismatch",
          order_id: o.id,
          amount_cents: Number(charge.amount || 0),
          details: {
            local_payment_status: o.payment_status,
            stripe_charge_status: charge.status,
            charge_id: charge.id,
          },
        });
      }

      // 2. Refund amount drift
      if (Math.abs(stripeRefundCents - localRefundCents) > TOLERANCE_CENTS) {
        alerts.push({
          severity: "warning",
          kind: "stripe_refund_drift",
          order_id: o.id,
          amount_cents: stripeRefundCents - localRefundCents,
          details: {
            local_refund_cents: localRefundCents,
            stripe_refund_cents: stripeRefundCents,
            charge_id: charge.id,
          },
        });
      }

      // 3. Recorded card processing differs from the fee Stripe actually took
      if (charge.status === "succeeded" && !feeChecked.has(charge.id)) {
        feeChecked.add(charge.id);
        const group = byCharge.get(o.stripe_charge_id) ?? [o];
        const fee = checkProcessingFee(
          group.map((g) => g.processing_fee_cents),
          stripeFeeCents(charge.balance_transaction as any),
        );
        if (fee.status === "drift") {
          alerts.push({
            severity: fee.severity,
            kind: "stripe_processing_fee_drift",
            order_id: o.id,
            amount_cents: fee.differenceCents,
            details: {
              recorded_fee_cents: fee.recordedCents,
              stripe_fee_cents: fee.stripeCents,
              charge_id: charge.id,
              order_ids: group.map((g) => g.id),
            },
          });
        }
      }
    } catch (e: any) {
      errors += 1;
      console.error("[stripe-reconcile] charge fetch failed", o.stripe_charge_id, e?.message);
      alerts.push({
        severity: "warning",
        kind: "stripe_charge_unreadable",
        order_id: o.id,
        amount_cents: null,
        details: { charge_id: o.stripe_charge_id, error: String(e?.message ?? e) },
      });
    }
  }

  let newAlerts = 0;
  if (alerts.length > 0) {
    // De-dupe against already-open alerts of the same kind for the same order.
    const orderIds = Array.from(new Set(alerts.map((a) => a.order_id)));
    const { data: existing } = await supabaseAdmin
      .from("financial_integrity_alerts" as any)
      .select("order_id,kind")
      .in("order_id", orderIds)
      .is("resolved_at", null);
    const existingSet = new Set(
      ((existing ?? []) as any[]).map((r) => `${r.order_id}::${r.kind}`),
    );
    const toInsert = alerts.filter((a) => !existingSet.has(`${a.order_id}::${a.kind}`));
    if (toInsert.length > 0) {
      const { error: insErr } = await supabaseAdmin
        .from("financial_integrity_alerts" as any)
        .insert(toInsert);
      if (insErr) console.error("[stripe-reconcile] insert alerts failed", insErr);
      else newAlerts = toInsert.length;
    }
  }

  return { scanned: rows.length, checked, newAlerts, errors };
}
