import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

/** Seller: this week's paid commission progress + VIP snapshots for weeks still under review. */
export const getMyWeeklyCommission = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { openReviewWeeks, refreshSellerWeeks } = await import("./vipReview.server");
    const { sellerPriorWeekSalesCents } = await import("./feePolicy.server");
    const { easternWeekStart } = await import("./feePolicy");
    const week = easternWeekStart(new Date());
    const { data: tracker } = await supabaseAdmin.from("seller_weekly_sales_tracker")
      .select("cumulative_sales_cents").eq("seller_id", context.userId).eq("week_start", week.toISOString()).maybeSingle();
    const paidThisWeekCents = tracker ? Number(tracker.cumulative_sales_cents) : await sellerPriorWeekSalesCents(supabaseAdmin, context.userId);
    const reviews = await refreshSellerWeeks(supabaseAdmin, context.userId, openReviewWeeks());
    const { data: adjustments } = await supabaseAdmin.from("seller_commission_adjustments")
      .select("id,adjustment_type,amount_cents,reason,created_at").eq("seller_id", context.userId)
      .order("created_at", { ascending: false }).limit(20);
    return { weekStart: week.toISOString(), paidThisWeekCents, reviews, adjustments: adjustments ?? [] };
  });

/** Admin: recalculate recent weeks for active sellers and list VIP reviews. */
export const adminListVipReviews = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ recalc: z.boolean().optional() }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertStaff, openReviewWeeks, refreshSellerWeeks } = await import("./vipReview.server");
    await assertStaff(supabaseAdmin, context.userId);
    const weeks = openReviewWeeks();
    if (data.recalc) {
      const since = weeks[weeks.length - 1].toISOString();
      const { data: rows } = await supabaseAdmin.from("orders").select("seller_id")
        .eq("payment_status", "paid").gte("paid_at", since).limit(5000);
      const sellers = Array.from(new Set((rows ?? []).map((r: any) => r.seller_id).filter(Boolean))).slice(0, 300);
      for (const s of sellers) await refreshSellerWeeks(supabaseAdmin, s as string, weeks);
    }
    const { data: reviews, error } = await supabaseAdmin.from("seller_weekly_vip_reviews").select("*")
      .order("week_start", { ascending: false }).order("eligible_vip_sales_cents", { ascending: false }).limit(200);
    if (error) throw new Error(error.message);
    const ids = Array.from(new Set((reviews ?? []).map((r: any) => r.seller_id)));
    const [{ data: profiles }, { data: trust }, { data: disputes }] = await Promise.all([
      supabaseAdmin.from("profiles").select("id,username,shop_name").in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]),
      supabaseAdmin.from("seller_trust").select("*").in("user_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]),
      supabaseAdmin.from("disputes").select("reported_user_id,lifecycle_status").in("reported_user_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]),
    ]);
    const reviewIds = (reviews ?? []).map((r: any) => r.id);
    const none = ["00000000-0000-0000-0000-000000000000"];
    const [{ data: credits }, { data: funds }] = await Promise.all([
      supabaseAdmin.from("seller_commission_adjustments").select("id,review_id,amount_cents").eq("adjustment_type", "vip_credit").in("review_id", reviewIds.length ? reviewIds : none),
      supabaseAdmin.from("seller_credit_funds" as any).select("adjustment_id,state,paid_out_cents,reversed_cents,last_error").in("seller_id", ids.length ? ids : none),
    ]);
    const fundBy = new Map(((funds ?? []) as any[]).map((f) => [f.adjustment_id, f]));
    const creditBy = new Map(((credits ?? []) as any[]).map((c) => [c.review_id, { id: c.id as string, amountCents: Number(c.amount_cents), fund: fundBy.get(c.id) ?? null }]));
    const byId = new Map((profiles ?? []).map((p: any) => [p.id, p]));
    const trustBy = new Map((trust ?? []).map((t: any) => [t.user_id, t]));
    return (reviews ?? []).map((r: any) => {
      const ds = (disputes ?? []).filter((d: any) => d.reported_user_id === r.seller_id);
      return {
        ...r,
        credit: creditBy.get(r.id) ?? null,
        seller: byId.get(r.seller_id) ?? null,
        trust: trustBy.get(r.seller_id) ?? null,
        disputeHistory: { total: ds.length, refunded: ds.filter((d: any) => String(d.lifecycle_status).startsWith("resolved_")).length },
      };
    });
  });

export const adminDecideVipReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    reviewId: z.string().uuid(), action: z.enum(["approve", "reject", "reopen"]), reason: z.string().trim().min(3).max(1000),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertStaff } = await import("./vipReview.server");
    await assertStaff(supabaseAdmin, context.userId);
    const { data: row, error } = await supabaseAdmin.rpc("decide_seller_vip_review", {
      _review_id: data.reviewId, _admin_id: context.userId, _action: data.action, _reason: data.reason,
    });
    if (error) throw new Error(error.message);
    return { status: (row as any)?.status as string };
  });

export const adminRecordCommissionAdjustment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    sellerId: z.string().uuid(), type: z.enum(["manual_credit", "manual_debit", "dispute_reconsideration"]),
    amountCents: z.number().int().positive().max(100_000_000), reason: z.string().trim().min(3).max(1000),
    orderId: z.string().uuid().optional(), reviewId: z.string().uuid().optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertStaff } = await import("./vipReview.server");
    await assertStaff(supabaseAdmin, context.userId);
    const { data: id, error } = await supabaseAdmin.rpc("record_seller_commission_adjustment", {
      _admin_id: context.userId, _seller_id: data.sellerId, _type: data.type, _amount_cents: data.amountCents,
      _reason: data.reason, _order_id: data.orderId ?? null, _review_id: data.reviewId ?? null,
    } as any);
    if (error) throw new Error(error.message);
    return { id: id as string };
  });

/** Owner: send one approved commission credit to the seller's payout account so it can be withdrawn. Once per credit; off until released. */
export const ownerSendCommissionCredit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ adjustmentId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: isOwner } = await supabaseAdmin.rpc("has_role", { _user_id: context.userId, _role: "owner" });
    if (!isOwner) throw new Error("Only the Owner can send a credit to a seller");
    const { creditSenderHere, sendSellerCredit } = await import("./sellerCreditFunding.server");
    const deps = await creditSenderHere(`owner:${context.userId}`);
    if (!deps) return { outcome: "off" as const, reason: "Sending credits to sellers is switched off." };
    const { data: adj } = await supabaseAdmin.from("seller_commission_adjustments").select("seller_id").eq("id", data.adjustmentId).maybeSingle();
    if (!adj) throw new Error("Credit not found");
    const table = deps.mode === "live" ? "stripe_accounts" : "stripe_test_accounts";
    const { data: acct } = await supabaseAdmin.from(table as any).select("stripe_account_id").eq("seller_id", (adj as any).seller_id).maybeSingle();
    if (!(acct as any)?.stripe_account_id) return { outcome: "held" as const, reason: "The seller has no payout account yet." };
    try {
      const r = await sendSellerCredit(data.adjustmentId, (acct as any).stripe_account_id, deps);
      return { outcome: r.outcome, reason: r.reason ?? null };
    } catch (e) {
      return { outcome: "refused" as const, reason: e instanceof Error ? e.message : "Could not send the credit" };
    }
  });

/** Owner: take back the part of a sent credit the seller has not withdrawn (for example after a refund of a credited order). */
export const ownerTakeBackCommissionCredit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ adjustmentId: z.string().uuid(), amountCents: z.number().int().positive().max(100_000_000), reason: z.string().trim().min(3).max(1000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: isOwner } = await supabaseAdmin.rpc("has_role", { _user_id: context.userId, _role: "owner" });
    if (!isOwner) throw new Error("Only the Owner can take a credit back");
    const { creditSenderHere, takeBackSellerCredit } = await import("./sellerCreditFunding.server");
    const deps = await creditSenderHere(`owner:${context.userId}`);
    if (!deps) return { ok: false as const, reason: "Sending credits to sellers is switched off." };
    const { data: fund } = await supabaseAdmin.from("seller_credit_funds" as any).select("transfer_id,state,amount_cents,paid_out_cents,reversed_cents").eq("adjustment_id", data.adjustmentId).maybeSingle();
    const f = fund as any;
    if (!f?.transfer_id || !["funded", "reversed"].includes(f.state)) return { ok: false as const, reason: "This credit was not sent." };
    // Checked before the provider is asked, so money is never pulled back beyond what the record allows.
    if (Number(f.reversed_cents) + data.amountCents > Number(f.amount_cents) - Number(f.paid_out_cents)) return { ok: false as const, reason: "Only the part of a credit the seller has not withdrawn can be taken back." };
    try {
      const r = await takeBackSellerCredit(data.adjustmentId, f.transfer_id, data.amountCents, data.reason, deps);
      return { ok: true as const, reversalId: r.reversalId };
    } catch (e) {
      return { ok: false as const, reason: e instanceof Error ? e.message : "Could not take the credit back" };
    }
  });
