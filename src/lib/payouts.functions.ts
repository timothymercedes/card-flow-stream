// Payout server functions — gates against v_seller_available_balance and
// allocates payouts back to orders FIFO on success.
import { createServerFn } from "@tanstack/react-start";
import { OWN_SALE_REFUSAL, isOwnSale } from "./staffConflict";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { z } from "zod";
import { withdrawalRequestInput } from "./withdrawalPolicy";

export const getAvailableBalance = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context;
    // Reading a balance must never collect a debt or change a seller's earnings.
    const { data: bal, error: balanceError } = await supabaseAdmin
      .from("v_seller_available_balance" as any)
      .select("available_cents, eligible_orders")
      .eq("seller_id", userId)
      .maybeSingle();

    // Pending/held figures come from the same database rules that gate withdrawals.
    const { data: bd, error: breakdownError } = await supabaseAdmin.rpc("seller_payout_breakdown" as any, { _seller: userId });
    const pendingCents = Number((bd as any)?.pending_cents ?? 0) + Number((bd as any)?.on_hold_cents ?? 0);

    const { data: holds, error: holdsError } = await supabaseAdmin
      .from("account_holds").select("id, reason").eq("user_id", userId).eq("status", "active");

    if (balanceError || breakdownError || holdsError || !bd) throw new Error("Withdrawal figures could not be read. Please try again.");

    return {
      availableCents: Number((bal as any)?.available_cents ?? 0),
      pendingCents,
      eligibleOrders: Number((bal as any)?.eligible_orders ?? 0),
      activeHolds: holds ?? [],
    };
  });

export const requestPayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => withdrawalRequestInput.parse(d))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    // Preview shares production balances: never enqueue a real withdrawal here.
    {
      const { currentPaymentMode } = await import("./paymentClients.server");
      const { withdrawalRequestsOpen } = await import("./withdrawalExecution");
      let mode: "test" | "live" | null;
      try { mode = currentPaymentMode(); } catch { mode = null; }
      if (!withdrawalRequestsOpen({ mode, backendUrl: process.env["SUPABASE_URL"] })) throw new Error("Seller withdrawals are disabled in preview. No payout was requested.");
    }
    // Withdrawal fees (built, switched off): no fee policy is approved, so this never refuses today. If a fee or instant
    // withdrawals were ever switched on before the collection step is installed, refuse rather than send an unfee'd or
    // wrongly fee'd payout.
    {
      const { FEE_NOT_READY_MESSAGE } = await import("./withdrawalFee");
      const { freeWithdrawalAllowed } = await import("./withdrawalFee.server");
      const { currentPaymentMode } = await import("./paymentClients.server");
      if (!(await freeWithdrawalAllowed(supabaseAdmin, currentPaymentMode() === "live" ? "live" : "sandbox"))) throw new Error(FEE_NOT_READY_MESSAGE);
    }
    // Where the money goes: the seller must have confirmed the masked destination, and it must be the destination on the
    // seller's own account right now. Unreadable, missing or changed: nothing is requested and no money moves. What was
    // confirmed is recorded (staff-only) before the request exists, and the sender checks it again before paying.
    const requestKey = data.requestKey ?? crypto.randomUUID();
    {
      const { destinationRequestProblem, DESTINATION_MESSAGES } = await import("./payoutDestination");
      const { readSellerPayoutDestination, recordDestinationConfirmed } = await import("./payoutDestination.server");
      const { currentPaymentMode } = await import("./paymentClients.server");
      const current = await readSellerPayoutDestination(supabaseAdmin, userId);
      const problem = destinationRequestProblem(data.destination, current);
      if (problem) throw new Error(problem);
      const account = current.state === "ok" ? current.account : undefined;
      if (!account || !data.destination || !(await recordDestinationConfirmed(supabaseAdmin, { sellerId: userId, requestKey, account, destination: data.destination, amountCents: data.amountCents, environment: currentPaymentMode() }))) throw new Error(DESTINATION_MESSAGES.unavailable);
    }
    // Local Pickup protection (inert until that package is installed and switched on): earnings already available are
    // applied to anything the seller owes PullBid Live before a withdrawal is considered. A missing step is not an error.
    const settled = await supabaseAdmin.rpc("pickup_settle_debt_from_available" as any, { _seller: userId, _key: `payout-request:${userId}:${crypto.randomUUID()}` });
    if (settled.error && !["PGRST202", "42883"].includes(settled.error.code ?? "")) console.error("[payouts] debt settlement failed", settled.error.code, settled.error.message);
    // Postage the seller owes (free shipping, their own promotion, their packaging information) is kept from released
    // earnings before the withdrawal is counted. Missing or failing, it changes nothing and never blocks the request.
    await (await import("./sellerPostage.server")).collectSellerPostage(supabaseAdmin, userId, `payout-request:${userId}:${crypto.randomUUID()}`);
    // One database step decides: it locks the seller, counts withdrawals already in progress and returns the same
    // withdrawal when the same request is repeated. The seller always comes from the signed-in session.
    const requested = await supabaseAdmin.rpc("seller_request_withdrawal" as any, { _seller: userId, _amount_cents: data.amountCents, _key: requestKey });
    if (!requested.error) {
      const payoutRequestId = (requested.data as any).id as string;
      // Send it now instead of waiting for the next scheduled run. Same sender, same checks and retry key; it sends
      // only where the sender is released, and anything unclear is left for the scheduled run to finish.
      try {
        const { senderHere, sendWithdrawal } = await import("./withdrawalSender.server");
        const deps = await senderHere(`request:${payoutRequestId}`);
        if (deps) await sendWithdrawal(payoutRequestId, userId, deps);
      } catch { /* The accepted request remains durable for a safe retry. */ }
      return { payoutRequestId };
    }
    if (!["PGRST202", "42883"].includes(requested.error.code ?? "")) {
      // Test-mode payout accounts are kept apart from real ones, and the withdrawal rule reads only the real records. On a
      // separate test copy that refusal is expected, so it is named plainly instead of a bare "could not start".
      const { withdrawalRefusalText } = await import("./withdrawalExecution");
      const { outsideProduction } = await import("./teamTestEnvironment");
      throw new Error(withdrawalRefusalText(requested.error.message, outsideProduction(process.env)));
    }
    // Databases without that step yet: the insert rule (assert_payout_within_available_balance) still decides.
    const { data: row, error } = await supabaseAdmin
      .from("payout_requests")
      .insert({ user_id: userId, amount_cents: data.amountCents, status: "requested", request_key: requestKey } as any)
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { payoutRequestId: row.id };
  });

// Admin-only: manually release payout eligibility for an order
/** Staff who also sell never hold or release the payout of their own sale; another authorized person decides it. */
async function assertNotOwnSale(actorId: string, orderId: string) {
  const { data: order, error } = await supabaseAdmin.from("orders").select("seller_id").eq("id", orderId).maybeSingle();
  if (error) throw new Error("That order could not be checked. Try again.");
  if (isOwnSale(actorId, (order as { seller_id?: string | null } | null)?.seller_id)) throw new Error(OWN_SALE_REFUSAL);
}

export const adminReleasePayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ orderId: z.string().uuid(), reason: z.string().min(3).max(500) }).parse(d))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { data: role } = await supabaseAdmin.rpc("has_role" as any, { _user_id: userId, _role: "admin" });
    const { data: ownerRole } = await supabaseAdmin.rpc("has_role" as any, { _user_id: userId, _role: "owner" });
    if (!role && !ownerRole) throw new Error("Admin only");
    await assertNotOwnSale(userId, data.orderId);

    // Mandatory checks (carrier delivery, disputes, investigations) live in the database
    // function and cannot be skipped; every decision is written to the payout ledger.
    const { data: result, error } = await supabaseAdmin.rpc("admin_decide_payout_hold" as any, {
      _actor: userId,
      _order_id: data.orderId,
      _decision: "release",
      _reason: data.reason,
    });
    if (error) throw new Error(error.message);

    await supabaseAdmin.from("admin_action_log" as any).insert({
      admin_id: userId,
      action: "release_payout_hold",
      target_id: data.orderId,
      notes: data.reason,
    } as any).then(() => null, () => null);

    return { ok: true, stillBlocked: ((result as any)?.still_blocked ?? null) as string | null };
  });

// Admin-only: place a payout hold on an order (recorded in the payout ledger).
export const adminHoldPayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ orderId: z.string().uuid(), reason: z.string().min(3).max(500) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertNotOwnSale(context.userId, data.orderId);
    const { error } = await supabaseAdmin.rpc("admin_decide_payout_hold" as any, {
      _actor: context.userId,
      _order_id: data.orderId,
      _decision: "hold",
      _reason: data.reason,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Seller trust profile — drives instant-payout percentage and freeze state.
export const getSellerTrustFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context;
    const { data, error } = await supabaseAdmin
      .from("seller_trust" as any)
      .select("completed_deliveries, tier, instant_release_pct, manual_override_pct, frozen")
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error("Seller trust figures could not be read. Please try again.");
    return {
      completed_deliveries: Number((data as any)?.completed_deliveries ?? 0),
      tier: ((data as any)?.tier ?? "new") as string,
      instant_release_pct: Number((data as any)?.instant_release_pct ?? 0),
      manual_override_pct:
        (data as any)?.manual_override_pct == null ? null : Number((data as any).manual_override_pct),
      frozen: !!(data as any)?.frozen,
    };
  });

// Full payable breakdown for a seller, netting locks / in-flight payouts / holds.
export const getSellerPayableFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context;
    const { readPayoutAmountTotal, readCountedLockCents } = await import("./payoutFigures.server");
    const results =
      await Promise.all([
        supabaseAdmin.rpc("seller_payout_breakdown" as any, { _seller: userId }),
        supabaseAdmin
          .from("seller_trust" as any)
          .select("tier, completed_deliveries, instant_release_pct, manual_override_pct, frozen")
          .eq("user_id", userId)
          .maybeSingle(),
        // Only locks on orders that are still counted in the available figure; see countedLockCents.
        readCountedLockCents((from, to) => supabaseAdmin
          .from("payout_locks" as any)
          .select("order_id, amount_cents", { count: "exact" })
          .eq("user_id", userId)
          .is("released_at", null).order("id").range(from, to) as any,
          (ids) => supabaseAdmin.from("orders").select("id, payment_status, refunded_amount").in("id", ids) as any),
        readPayoutAmountTotal((from, to) => supabaseAdmin
          .from("payout_requests" as any)
          .select("amount_cents", { count: "exact" })
          .eq("user_id", userId)
          .in("status", ["requested", "processing"]).order("id").range(from, to), "amount_cents"),
        readPayoutAmountTotal((from, to) => supabaseAdmin
          .from("account_holds" as any)
          .select("balance_owed_cents", { count: "exact" })
          .eq("user_id", userId)
          .eq("status", "active")
          .order("id").range(from, to), "balance_owed_cents"),
      ]);

    if (results[0].error || results[1].error || !results[0].data) throw new Error("Withdrawal figures could not be read. Please try again.");
    const [{ data: bd }, { data: trust }, locked_cents, in_flight_cents, owed_cents] = results;
    const b = (bd ?? {}) as any;
    const available_cents = Number(b.available_cents ?? 0);
    const pending_cents = Number(b.pending_cents ?? 0);
    const on_hold_cents = Number(b.on_hold_cents ?? 0);

    const frozen = !!(trust as any)?.frozen;
    const instant_pct = Number(b.release_pct ?? 10);
    const payable_cents = frozen
      ? 0
      : Math.max(0, available_cents - locked_cents - in_flight_cents - owed_cents);

    // Which release rule the database is running: 100 for a seller with no deliveries means every seller gets the whole order.
    const { data: baseShare, error: shareError } = await supabaseAdmin.rpc("payout_tier_pct" as any, { _deliveries: 0 });
    if (shareError || baseShare == null) throw new Error("The seller release rule could not be read. Please try again.");
    const { currentPaymentMode } = await import("./paymentClients.server");
    const { withdrawalRequestsOpen } = await import("./withdrawalExecution");
    let mode: "test" | "live" | null;
    try { mode = currentPaymentMode(); } catch { mode = null; }

    return {
      requests_enabled: withdrawalRequestsOpen({ mode, backendUrl: process.env["SUPABASE_URL"] }),
      total_earnings_cents: Number(b.total_earnings_cents ?? 0),
      paid_out_cents: Number(b.paid_out_cents ?? 0),
      available_cents,
      pending_cents,
      on_hold_cents,
      locked_cents,
      in_flight_cents,
      owed_cents,
      payable_cents,
      instant_pct,
      full_release: Number(baseShare) === 100,
      completed_deliveries: Number((trust as any)?.completed_deliveries ?? 0),
      countdowns: ((b.countdowns ?? []) as any[]).map((c) => ({
        order_id: String(c.order_id),
        title: (c.title ?? null) as string | null,
        release_at: String(c.release_at),
        amount_cents: Number(c.amount_cents ?? 0),
      })),
      holds: ((b.holds ?? []) as any[]).map((h) => ({
        order_id: String(h.order_id),
        title: (h.title ?? null) as string | null,
        reason: String(h.reason ?? "payout_hold"),
        amount_cents: Number(h.amount_cents ?? 0),
      })),
      tier: ((trust as any)?.tier ?? "new") as string,
      frozen,
    };
  });

// Alias kept in sync with the component import name.
export const requestPayoutFn = requestPayout;

// Admin-only: override a seller's instant-release percentage and/or freeze state.
export const adminOverrideTrustFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        userId: z.guid(),
        instantPct: z.number().int().min(0).max(100).nullable().optional(),
        frozen: z.boolean().optional(),
        reason: z.string().trim().min(3).max(500),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId: adminId } = context;
    const { data: role } = await supabaseAdmin.rpc("has_role" as any, { _user_id: adminId, _role: "admin" });
    const { data: ownerRole } = await supabaseAdmin.rpc("has_role" as any, { _user_id: adminId, _role: "owner" });
    if (!role && !ownerRole) throw new Error("Admin only");
    // Staff may never change their own payout release or freeze state.
    if (data.userId === adminId) throw new Error("You can't change your own payout settings");

    const patch: Record<string, any> = { user_id: data.userId, updated_at: new Date().toISOString() };
    if (data.instantPct !== undefined) patch.manual_override_pct = data.instantPct;
    if (data.frozen !== undefined) patch.frozen = data.frozen;

    const { error } = await supabaseAdmin
      .from("seller_trust" as any)
      .upsert(patch, { onConflict: "user_id" });
    if (error) throw new Error(error.message);

    await supabaseAdmin
      .from("admin_action_log" as any)
      .insert({
        admin_id: adminId,
        action: "override_seller_trust",
        target_id: data.userId,
        notes: data.reason,
      } as any)
      .then(() => null, () => null);

    return { ok: true };
  });

export const getSellerShippingAnalytics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context;
    const { data } = await supabaseAdmin
      .from("mv_seller_shipping_analytics" as any)
      .select("*")
      .eq("seller_id", userId)
      .maybeSingle();
    return { analytics: data ?? null };
  });

// Owner/admin: orders whose payout is held, with the screening signals and ledger trail.
export const listPayoutHoldsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context;
    const [{ data: isAdmin }, { data: isOwner }] = await Promise.all([
      supabaseAdmin.rpc("has_role" as any, { _user_id: userId, _role: "admin" }),
      supabaseAdmin.rpc("has_role" as any, { _user_id: userId, _role: "owner" }),
    ]);
    if (!isAdmin && !isOwner) throw new Error("Admin only");

    const { data: orders } = await supabaseAdmin
      .from("orders")
      .select("id, title, seller_id, buyer_id, seller_payout_amount, payout_hold_reason, carrier_delivered_at, payout_eligible_at")
      .eq("payout_held", true)
      .order("carrier_delivered_at", { ascending: false, nullsFirst: false })
      .limit(100);
    const ids = ((orders as any[]) ?? []).map((o) => o.id);
    const { data: events } = ids.length
      ? await supabaseAdmin
          .from("payout_ledger_events" as any)
          .select("order_id, event, reason, details, actor_id, created_at")
          .in("order_id", ids)
          .order("created_at", { ascending: false })
      : { data: [] as any[] };
    return {
      holds: ((orders as any[]) ?? []).map((o) => ({
        order_id: o.id as string,
        title: (o.title ?? null) as string | null,
        seller_id: o.seller_id as string,
        amount_cents: Math.round(Number(o.seller_payout_amount ?? 0) * 100),
        reason: (o.payout_hold_reason ?? "payout_hold") as string,
        carrier_delivered_at: (o.carrier_delivered_at ?? null) as string | null,
        signals: (((events as any[]) ?? []).find((e) => e.order_id === o.id && e.event === "hold_placed")?.details?.signals ?? []) as string[],
        history: ((events as any[]) ?? [])
          .filter((e) => e.order_id === o.id)
          .map((e) => ({ event: String(e.event), reason: (e.reason ?? null) as string | null, at: String(e.created_at) })),
      })),
    };
  });
