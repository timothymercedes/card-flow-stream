/**
 * Late payment protection (owner rule, Dec 8 2026): a payment that succeeds for an order that no longer exists,
 * or after its hold was released, is never just refused. It is recorded once as a recovery case, refunded in
 * full through Stripe with a fixed idempotency key, and marked refunded only when Stripe confirms the refund.
 *
 * Switched on only when the server setting LATE_PAYMENT_RECOVERY_RELEASED is exactly "true"; until the owner
 * approves that, payment notices behave exactly as before. The case tables come from the database candidate
 * release-candidates/master-platform/schema/08b; where they are not installed the refund still runs (Stripe
 * keeps the reason on the refund itself) and the result says the case was not recorded.
 */
export type RecoveryKind = "late_after_release" | "hold_lost" | "order_missing" | "duplicate_charge";
export type RecoveryStatus = "refund_required" | "refund_requested" | "refunded" | "honored" | "needs_staff";

export type RecoveryIntent = {
  id: string;
  /** Cents actually collected. */
  amount: number;
  livemode: boolean;
  metadata: Record<string, string | undefined>;
  /** True when the charge sent money to a seller account, so the transfer and fee must be pulled back too. */
  hasSellerTransfer: boolean;
};

type RpcResult = { data: unknown; error: { code?: string; message?: string } | null };
export type RecoveryDb = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<RpcResult> };
export type RecoveryRefund = { id: string; status: string | null; amount: number };
export type RecoveryStripe = {
  createRefund: (params: Record<string, unknown>, idempotencyKey: string) => Promise<RecoveryRefund>;
  listRefunds: (paymentIntentId: string) => Promise<RecoveryRefund[]>;
};

export type RecoveryOutcome = {
  /** Whether a permanent case exists for this payment (false only where the case tables are not installed). */
  recorded: boolean;
  status: RecoveryStatus;
  refundId: string | null;
  /** True when this call did not ask Stripe for anything because the case was already resolved. */
  alreadyResolved: boolean;
};

export function lateRecoveryReleased(): boolean {
  return process.env["LATE_PAYMENT_RECOVERY_RELEASED"] === "true";
}

/** The one idempotency key for a payment's recovery refund: retries and repeated notices can never refund twice. */
export function recoveryRefundKey(paymentIntentId: string): string {
  return `refund:payment-recovery:${paymentIntentId}`;
}

function notInstalled(error: { code?: string } | null): boolean {
  return !!error && (error.code === "PGRST202" || error.code === "42883" || error.code === "PGRST205" || error.code === "42P01");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function recoverPayment(
  db: RecoveryDb,
  stripe: RecoveryStripe,
  intent: RecoveryIntent,
  kind: RecoveryKind,
  detail: Record<string, unknown> = {},
): Promise<RecoveryOutcome> {
  if (!(intent.amount > 0)) throw new Error("A recovery needs the amount that was collected");
  const buyerId = intent.metadata["buyer_id"];
  let caseId: string | null = null;
  let status: RecoveryStatus = "refund_required";
  let recorded = false;

  if (buyerId && UUID.test(buyerId)) {
    const sellerId = intent.metadata["seller_id"];
    const opened = await db.rpc("record_payment_recovery", {
      _environment: intent.livemode ? "live" : "sandbox",
      _payment_intent_id: intent.id,
      _kind: kind,
      _buyer_id: buyerId,
      _amount_cents: intent.amount,
      _seller_id: sellerId && UUID.test(sellerId) ? sellerId : null,
      _detail: detail,
    });
    if (opened.error && !notInstalled(opened.error)) throw new Error(`Recovery case could not be recorded: ${opened.error.message ?? opened.error.code}`);
    const row = opened.error ? null : (opened.data as { case_id?: string; status?: RecoveryStatus } | null);
    if (row?.case_id) {
      recorded = true;
      caseId = row.case_id;
      status = row.status ?? "refund_required";
    }
  }
  if (status === "refunded" || status === "honored") return { recorded, status, refundId: null, alreadyResolved: true };

  const advance = async (to: RecoveryStatus, refund: RecoveryRefund | null, note: string | null): Promise<void> => {
    if (!caseId) return;
    const moved = await db.rpc("advance_payment_recovery", {
      _case_id: caseId, _to: to, _refund_id: refund?.id ?? null,
      _refunded_cents: to === "refunded" ? refund?.amount ?? null : null, _note: note,
    });
    if (moved.error) throw new Error(`Recovery case could not be updated: ${moved.error.message ?? moved.error.code}`);
    const answer = moved.data as { ok?: boolean; reason?: string } | null;
    if (answer && answer.ok === false) throw new Error(`Recovery case refused the update: ${answer.reason ?? "unknown"}`);
  };

  let refund: RecoveryRefund | null = null;
  try {
    refund = await stripe.createRefund(
      {
        payment_intent: intent.id,
        reason: "requested_by_customer",
        ...(intent.hasSellerTransfer ? { reverse_transfer: true, refund_application_fee: true } : {}),
        metadata: { reason: `payment_recovery:${kind}`, ...(caseId ? { recovery_case_id: caseId } : {}) },
      },
      recoveryRefundKey(intent.id),
    );
  } catch (e) {
    // A notice repeated after the idempotency window finds the charge already refunded: confirm it from Stripe.
    const code = (e as { code?: string } | null)?.code;
    if (code === "charge_already_refunded") {
      const done = (await stripe.listRefunds(intent.id)).filter((r) => r.status === "succeeded");
      const total = done.reduce((sum, r) => sum + r.amount, 0);
      const first = done[0];
      if (first && total === intent.amount) refund = { id: first.id, status: "succeeded", amount: total };
    }
    if (!refund) {
      await advance("needs_staff", null, `Refund could not be started automatically (${code ?? "provider error"}); manual refund required.`);
      return { recorded, status: "needs_staff", refundId: null, alreadyResolved: false };
    }
  }

  // Completed only on Stripe's confirmation, for the full amount. Anything else stays open.
  if (refund.status === "succeeded" && refund.amount === intent.amount) {
    await advance("refunded", refund, null);
    return { recorded, status: "refunded", refundId: refund.id, alreadyResolved: false };
  }
  if (refund.status === "pending" || refund.status === "requires_action") {
    await advance("refund_requested", refund, null);
    return { recorded, status: "refund_requested", refundId: refund.id, alreadyResolved: false };
  }
  await advance("needs_staff", refund, `Refund ${refund.id} returned "${refund.status ?? "unknown"}" for ${refund.amount} of ${intent.amount} cents; manual check required.`);
  return { recorded, status: "needs_staff", refundId: refund.id, alreadyResolved: false };
}

export type OpenRecoveryCase = { id: string; amount_cents: number };

/**
 * Called when Stripe later reports refunds on a charge: a case still waiting for its refund is completed only
 * if Stripe's own list shows succeeded refunds for the full amount. Returns whether a case was completed.
 */
export async function confirmRecoveryRefund(
  db: RecoveryDb,
  stripe: Pick<RecoveryStripe, "listRefunds">,
  findWaitingCase: (paymentIntentId: string) => Promise<OpenRecoveryCase | null>,
  paymentIntentId: string,
): Promise<boolean> {
  const waiting = await findWaitingCase(paymentIntentId);
  if (!waiting) return false;
  const done = (await stripe.listRefunds(paymentIntentId)).filter((r) => r.status === "succeeded");
  const total = done.reduce((sum, r) => sum + r.amount, 0);
  const first = done[0];
  if (!first || total !== waiting.amount_cents) return false;
  const moved = await db.rpc("advance_payment_recovery", { _case_id: waiting.id, _to: "refunded", _refund_id: first.id, _refunded_cents: total, _note: null });
  if (moved.error) throw new Error(`Recovery case could not be completed: ${moved.error.message ?? moved.error.code}`);
  return (moved.data as { ok?: boolean } | null)?.ok === true;
}
