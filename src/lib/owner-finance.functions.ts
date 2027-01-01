import { TRUSTED_MARKETPLACE_COMMISSION_RATE } from "./marketplaceCommission";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { auditRange, orderAuditFilter } from "./orderAuditSecurity";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { buildSalesTaxReport, fallbackSalesTaxReport, splitRevenueSummary, withoutHeldTax } from "./revenueKinds";
import { buildShippingRevenueReport, inactiveShippingRevenueReport } from "./shippingMargin";

async function assertOwner(supabase: any, userId: string) {
  const { data } = await supabase.from("user_roles").select("role").eq("user_id", userId);
  const roles = ((data ?? []) as any[]).map((r) => r.role);
  if (!roles.includes("owner")) throw new Error("forbidden: owner role required");
}

const RangeSchema = z.object({
  sinceDays: z.number().int().min(0).max(3650).optional(),
  since: z.string().datetime().optional(),
  until: z.string().datetime().optional(),
});
type RangeInput = z.infer<typeof RangeSchema>;

function resolveRange(r: RangeInput) {
  const since = r.since
    ? r.since
    : r.sinceDays
    ? new Date(Date.now() - r.sinceDays * 86400000).toISOString()
    : null;
  const until = r.until ?? null;
  return { since, until };
}

// ---- Overview ---------------------------------------------------------------
export const getOwnerFinanceOverviewFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => RangeSchema.parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);
    const { since, until } = resolveRange(data);

    const { supabaseAdmin: ledgerDb } = await import("@/integrations/supabase/client.server");
    const shippingLedger = await (await import("./shippingFunds.server")).readShippingLedgerTotals(ledgerDb);
    const [revSummary, platformBalance, shipping, personal, taxSummary, shipRevenue] = await Promise.all([
      supabase.rpc("admin_revenue_summary" as any, { _since: since }),
      supabase.rpc("compute_platform_available" as any),
      supabase.rpc("admin_shipping_margin" as any, { _since: since, _until: until }),
      supabase.rpc("admin_personal_sales_summary" as any, { _since: since, _until: until }),
      supabase.rpc("admin_sales_tax_summary" as any, { _since: since, _until: until }),
      supabase.rpc("admin_shipping_revenue_summary" as any, { _since: since, _until: until }),
    ]);

    if (revSummary.error) throw new Error(revSummary.error.message);
    if (platformBalance.error) throw new Error(platformBalance.error.message);
    if (shipping.error) throw new Error(shipping.error.message);
    if (personal.error) throw new Error(personal.error.message);
    // PGRST202 = the tax report is not in the database yet; any other failure is a real error.
    const taxReportMissing = taxSummary.error?.code === "PGRST202";
    if (taxSummary.error && !taxReportMissing) throw new Error(taxSummary.error.message);
    // Shipping Margin Revenue report: not in the database until the owner approves that change.
    const shipReportMissing = shipRevenue.error?.code === "PGRST202";
    if (shipRevenue.error && !shipReportMissing) throw new Error(shipRevenue.error.message);
    const shippingRevenue = shipReportMissing ? inactiveShippingRevenueReport : buildShippingRevenueReport(shipRevenue.data as any[]);

    // Sales tax is held for tax authorities: it never counts as gross, losses or net earnings.
    const { byKind, grossCents, lossesCents, tax: periodTax, protectedShippingCents } = splitRevenueSummary(revSummary.data as any[]);

    const plat = Array.isArray(platformBalance.data) ? platformBalance.data[0] : platformBalance.data;
    const ship = Array.isArray(shipping.data) ? shipping.data[0] : shipping.data;
    const pers = Array.isArray(personal.data) ? personal.data[0] : personal.data;

    let platform = {
      netEarningsCents: Number(plat?.net_earnings_cents ?? 0),
      pendingPayoutsCents: Number(plat?.payouts_pending_cents ?? 0),
      completedPayoutsCents: Number(plat?.payouts_completed_cents ?? 0),
      availableCents: Number(plat?.available_cents ?? 0),
    };
    let salesTax = buildSalesTaxReport(taxSummary.data as any[]);
    if (taxReportMissing) {
      // Until the database change is approved it still counts tax as earnings, so take it out here.
      let allTimeTax = periodTax;
      if (since) {
        const allTime = await supabase.rpc("admin_revenue_summary" as any, { _since: null });
        if (allTime.error) throw new Error(allTime.error.message);
        allTimeTax = splitRevenueSummary(allTime.data as any[]).tax;
      }
      platform = withoutHeldTax(platform, allTimeTax.heldCents);
      salesTax = fallbackSalesTaxReport(periodTax, allTimeTax);
    }

    // Shipping adjustment fees are protected shipping money: taken out of company earnings and the available amount.
    {
      let allTimeProtected = protectedShippingCents;
      if (since && protectedShippingCents > 0) {
        const allTime = await supabase.rpc("admin_revenue_summary" as any, { _since: null });
        if (allTime.error) throw new Error(allTime.error.message);
        allTimeProtected = splitRevenueSummary(allTime.data as any[]).protectedShippingCents;
      }
      if (allTimeProtected > 0) platform = withoutHeldTax(platform, allTimeProtected);
    }

    return {
      byKind,
      grossCents,
      lossesCents,
      netCents: grossCents + lossesCents,
      protectedShippingCents,
      platform,
      salesTax,
      shippingRevenue,
      shippingLedger,
      shipping: {
        chargedCents: Number(ship?.shipping_charged_cents ?? 0),
        labelCostCents: Number(ship?.label_cost_cents ?? 0),
        grossMarginCents: Number(ship?.shipping_gross_margin_cents ?? 0),
        adjFeesCents: Number(ship?.adjustment_fees_cents ?? 0),
        adjLossesCents: Number(ship?.adjustment_losses_cents ?? 0),
        netMarginCents: Number(ship?.net_shipping_margin_cents ?? 0),
      },

      personal: {
        orderCount: Number(pers?.order_count ?? 0),
        grossSalesCents: Number(pers?.gross_sales_cents ?? 0),
        commissionPaidCents: Number(pers?.commission_paid_cents ?? 0),
        netPayoutCents: Number(pers?.net_payout_cents ?? 0),
        refundedCents: Number(pers?.refunded_cents ?? 0),
      },
    };
  });

// ---- Revenue by period (trend) ---------------------------------------------
export const getRevenueByPeriodFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    RangeSchema.extend({ bucket: z.enum(["day", "week", "month", "year"]) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);
    const { since, until } = resolveRange(data);
    const { data: rows, error } = await supabase.rpc("admin_revenue_by_period" as any, {
      _bucket: data.bucket,
      _since: since,
      _until: until,
    });
    if (error) throw new Error(error.message);
    return { rows: (rows ?? []) as any[] };
  });

// ---- Revenue by stream ------------------------------------------------------
export const getRevenueByStreamFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => RangeSchema.extend({ limit: z.number().int().min(1).max(200).optional() }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);
    const { since, until } = resolveRange(data);
    const { data: rows, error } = await supabase.rpc("admin_revenue_by_stream" as any, {
      _since: since,
      _until: until,
      _limit: data.limit ?? 50,
    });
    if (error) throw new Error(error.message);
    return { rows: (rows ?? []) as any[] };
  });

// ---- Revenue by seller ------------------------------------------------------
export const getRevenueBySellerFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => RangeSchema.extend({ limit: z.number().int().min(1).max(200).optional() }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);
    const { since, until } = resolveRange(data);
    const { data: rows, error } = await supabase.rpc("admin_revenue_by_seller" as any, {
      _since: since,
      _until: until,
      _limit: data.limit ?? 50,
    });
    if (error) throw new Error(error.message);
    return { rows: (rows ?? []) as any[] };
  });

// ---- Owner's personal orders -----------------------------------------------
export const getOwnerPersonalOrdersFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => RangeSchema.extend({ limit: z.number().int().min(1).max(200).optional() }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);
    const { since, until } = resolveRange(data);
    let q = supabase
      .from("orders")
      .select("id,title,amount,commission_amount,seller_payout_amount,shipping_amount,payment_status,status,stream_id,created_at,buyer_id")
      .eq("seller_id", userId)
      .order("created_at", { ascending: false })
      .limit(data.limit ?? 50);
    if (since) q = q.gte("created_at", since);
    if (until) q = q.lt("created_at", until);
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    return { rows: (rows ?? []) as any[] };
  });

// ---- Platform payouts -------------------------------------------------------
export const listPlatformPayoutsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ limit: z.number().int().min(1).max(200).optional() }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);
    const { data: rows, error } = await supabase
      .from("platform_payouts" as any)
      .select("*")
      .order("created_at", { ascending: false })
      .limit(data.limit ?? 100);
    if (error) throw new Error(error.message);
    return { rows: (rows ?? []) as any[] };
  });

export const requestPlatformPayoutFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      amountCents: z.number().int().positive().max(10_000_000_00),
      destination: z.enum(["platform_bank", "owner_personal"]),
      notes: z.string().max(500).optional(),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);
    const { data: row, error } = await supabase.rpc("request_platform_payout" as any, {
      _amount_cents: data.amountCents,
      _destination: data.destination,
      _notes: data.notes ?? null,
    });
    if (error) throw new Error(error.message);
    return row;
  });

// ---- Owner's personal seller payouts (filter of payout_requests) ----------
export const listOwnerPersonalPayoutsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ limit: z.number().int().min(1).max(200).optional() }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);
    const { data: rows, error } = await supabase
      .from("payout_requests")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(data.limit ?? 100);
    if (error) throw new Error(error.message);
    return { rows: (rows ?? []) as any[] };
  });

// ---- Platform-wide order audit (Phase 5) -----------------------------------
export const getOrdersAuditFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    RangeSchema.extend({
      limit: z.number().int().min(1).max(500).optional(),
      sellerId: z.guid().optional(),
      paymentStatus: z.string().max(40).optional(),
      search: z.string().max(120).optional(),
    }).parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);
    const active = await supabase.rpc("security_actor_active" as any);
    if (active.error || active.data !== true) throw new Error("Owner account is not active.");
    const { since, until } = auditRange(data);
    // The Owner may always see order addresses, but members hold no direct read of those columns
    // (column lock), so this read uses the server client. It therefore repeats the check the orders
    // read rule makes for staff: the personal staff code must be unlocked for this sign-in.
    const { assertStaffCodeUnlocked } = await import("./staffCode.server");
    await assertStaffCodeUnlocked(supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let q = supabaseAdmin
      .from("orders")
      .select(
        "id,order_number,title,amount,shipping_amount,commission_rate,commission_amount,seller_payout_amount,refunded_amount,payment_status,status,seller_id,buyer_id,stream_id,stripe_charge_id,stripe_payment_intent_id,tracking_number,carrier,ship_name,ship_city,ship_state,created_at,paid_at,refunded_at,shipment_verified_at",
      )
      .order("created_at", { ascending: false })
      .limit(data.limit ?? 200);
    if (since) q = q.gte("created_at", since);
    if (until) q = q.lt("created_at", until);
    if (data.sellerId) q = q.eq("seller_id", data.sellerId);
    if (data.paymentStatus) q = q.eq("payment_status", data.paymentStatus);
    if (data.search) {
      const filter = orderAuditFilter(data.search);
      if (filter) q = q.or(filter);
    }
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);

    // Label cost and shipping margin are private (owner/admin only) and never stored on the order row.
    const orderIds = ((rows ?? []) as any[]).map((o) => o.id as string);
    const labelCostByOrder = new Map<string, number>();
    const marginByOrder = new Map<string, number>();
    if (orderIds.length) {
      const [labels, margins] = await Promise.all([
        supabase.from("shipping_label_costs" as any).select("order_id,cost_cents,adjustment_cents,refunded_cents,environment").in("order_id", orderIds),
        supabase.from("platform_revenue").select("order_id,amount_cents").eq("kind", "shipping_margin" as any).in("order_id", orderIds),
      ]);
      // PGRST205 / 42P01 = label cost records are not in the database until that change is approved.
      if (labels.error && !["PGRST205", "42P01"].includes(String(labels.error.code))) throw new Error(labels.error.message);
      if (margins.error) throw new Error(margins.error.message);
      for (const l of ((labels.data ?? []) as any[])) {
        if (l.environment !== "production") continue;
        labelCostByOrder.set(l.order_id, (labelCostByOrder.get(l.order_id) ?? 0) + Number(l.cost_cents || 0) + Number(l.adjustment_cents || 0) - Number(l.refunded_cents || 0));
      }
      for (const m of ((margins.data ?? []) as any[])) marginByOrder.set(m.order_id, (marginByOrder.get(m.order_id) ?? 0) + Number(m.amount_cents || 0));
    }

    // Compute drift per row: subtotal = amount - shipping; expected commission = subtotal * rate
    const audited = ((rows ?? []) as any[]).map((o) => {
      const amountCents = Math.round(Number(o.amount || 0) * 100);
      const shippingCents = Math.round(Number(o.shipping_amount || 0) * 100);
      const subtotalCents = Math.max(0, amountCents - shippingCents);
      const commissionCents = Math.round(Number(o.commission_amount || 0) * 100);
      const payoutCents = Math.round(Number(o.seller_payout_amount || 0) * 100);
      // The order's own recorded rate (0 for company retail). Only a missing rate falls back, to the Standard rate.
      const rate = o.commission_rate != null && Number.isFinite(Number(o.commission_rate)) ? Number(o.commission_rate) : TRUSTED_MARKETPLACE_COMMISSION_RATE;
      const expectedCommission = Math.round(subtotalCents * rate);
      const expectedPayout = subtotalCents - expectedCommission;
      const commissionDrift = commissionCents - expectedCommission;
      const payoutDrift = payoutCents - expectedPayout;
      const sumDrift = commissionCents + payoutCents - subtotalCents;
      return {
        ...o,
        amountCents,
        shippingCents,
        subtotalCents,
        commissionCents,
        payoutCents,
        labelCostCents: labelCostByOrder.get(o.id) ?? 0,
        shippingMarginCents: marginByOrder.get(o.id) ?? 0,
        refundedCents: Math.round(Number(o.refunded_amount || 0) * 100),
        expectedCommission,
        expectedPayout,
        commissionDrift,
        payoutDrift,
        sumDrift,
        hasDrift: Math.abs(commissionDrift) > 2 || Math.abs(payoutDrift) > 2 || Math.abs(sumDrift) > 2,
      };
    });
    return { rows: audited };
  });

// ---- Shipping Margin Revenue: owner actions ---------------------------------
/** Re-checks every order with an app label and corrects the earnings ledger where it differs from the rules. */
export const recheckShippingMarginsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);
    const { data, error } = await supabase.rpc("admin_reconcile_shipping_margins" as any);
    if (error) {
      if (error.code === "PGRST202") return { ok: false as const, error: "Shipping margin tracking is waiting for your approval and is not switched on yet." };
      throw new Error(error.message);
    }
    const row = Array.isArray(data) ? data[0] : data;
    return { ok: true as const, checked: Number(row?.orders_checked ?? 0), corrected: Number(row?.orders_corrected ?? 0), correctedCents: Number(row?.corrected_cents ?? 0) };
  });

/** Records a carrier's later change to a label charge (re-weigh, address correction, credit). Counted once per reference. */
export const recordLabelAdjustmentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      transactionId: z.string().trim().min(1).max(120),
      deltaCents: z.number().int().min(-1_000_000).max(1_000_000).refine((v) => v !== 0, "Enter an amount"),
      reference: z.string().trim().min(1).max(120),
      notes: z.string().trim().max(300).optional(),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await supabaseAdmin.rpc("record_label_adjustment" as any, {
      _transaction_id: data.transactionId, _delta_cents: data.deltaCents, _event_key: data.reference, _actor: userId, _notes: data.notes ?? null,
    });
    if (error) {
      if (error.code === "PGRST202") return { ok: false as const, error: "Shipping margin tracking is waiting for your approval and is not switched on yet." };
      return { ok: false as const, error: /not found/i.test(error.message) ? "No label with that carrier reference." : /exceeds|refunded/i.test(error.message) ? error.message : "Couldn't record the adjustment." };
    }
    return { ok: true as const, duplicate: result === "duplicate" };
  });
