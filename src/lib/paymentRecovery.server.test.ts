import { afterEach, describe, expect, it, vi } from "vitest";
import { confirmRecoveryRefund, lateRecoveryReleased, recoverPayment, recoveryRefundKey, type RecoveryDb, type RecoveryIntent, type RecoveryRefund, type RecoveryStripe } from "./paymentRecovery.server";

const BUYER = "00000000-0000-0000-0000-000000000006";
const intent: RecoveryIntent = { id: "pi_late_1", amount: 2800, livemode: false, metadata: { buyer_id: BUYER }, hasSellerTransfer: true };

function makeDb(opts: { installed?: boolean; existingStatus?: string } = {}) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const db: RecoveryDb = {
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      if (opts.installed === false) return { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
      if (fn === "record_payment_recovery") return { data: { case_id: "case-1", created: !opts.existingStatus, status: opts.existingStatus ?? "refund_required" }, error: null };
      return { data: { ok: true }, error: null };
    },
  };
  return { db, calls };
}
function makeStripe(result: RecoveryRefund | { throws: { code: string } }, listed: RecoveryRefund[] = []) {
  const created: Array<{ params: Record<string, unknown>; key: string }> = [];
  const stripe: RecoveryStripe = {
    createRefund: async (params, key) => {
      created.push({ params, key });
      if ("throws" in result) throw result.throws;
      return result;
    },
    listRefunds: async () => listed,
  };
  return { stripe, created };
}

afterEach(() => vi.unstubAllEnvs());

describe("late payment protection", () => {
  it("stays off until the owner releases it", () => {
    vi.stubEnv("LATE_PAYMENT_RECOVERY_RELEASED", "");
    expect(lateRecoveryReleased()).toBe(false);
    vi.stubEnv("LATE_PAYMENT_RECOVERY_RELEASED", "TRUE");
    expect(lateRecoveryReleased()).toBe(false);
    vi.stubEnv("LATE_PAYMENT_RECOVERY_RELEASED", "true");
    expect(lateRecoveryReleased()).toBe(true);
  });

  it("records one case, refunds in full with the fixed key, and marks it refunded only on Stripe's confirmation", async () => {
    const { db, calls } = makeDb();
    const { stripe, created } = makeStripe({ id: "re_1", status: "succeeded", amount: 2800 });
    const out = await recoverPayment(db, stripe, intent, "late_after_release");
    expect(out).toEqual({ recorded: true, status: "refunded", refundId: "re_1", alreadyResolved: false });
    expect(created).toHaveLength(1);
    expect(created[0]?.key).toBe(recoveryRefundKey("pi_late_1"));
    expect(created[0]?.params).toMatchObject({ payment_intent: "pi_late_1", reverse_transfer: true, refund_application_fee: true });
    expect(created[0]?.params).not.toHaveProperty("amount");
    const advance = calls.find((c) => c.fn === "advance_payment_recovery");
    expect(advance?.args).toMatchObject({ _to: "refunded", _refund_id: "re_1", _refunded_cents: 2800 });
  });

  it("a refund Stripe has not confirmed yet is not marked refunded", async () => {
    const { db, calls } = makeDb();
    const { stripe } = makeStripe({ id: "re_2", status: "pending", amount: 2800 });
    const out = await recoverPayment(db, stripe, intent, "late_after_release");
    expect(out.status).toBe("refund_requested");
    expect(calls.some((c) => c.args["_to"] === "refunded")).toBe(false);
  });

  it("a partial or failed refund goes to staff, never to refunded", async () => {
    for (const refund of [{ id: "re_3", status: "succeeded", amount: 1000 }, { id: "re_4", status: "failed", amount: 2800 }]) {
      const { db, calls } = makeDb();
      const { stripe } = makeStripe(refund);
      const out = await recoverPayment(db, stripe, intent, "order_missing");
      expect(out.status).toBe("needs_staff");
      expect(calls.some((c) => c.args["_to"] === "refunded")).toBe(false);
    }
  });

  it("a repeated payment notice for a refunded case asks Stripe for nothing", async () => {
    const { db } = makeDb({ existingStatus: "refunded" });
    const { stripe, created } = makeStripe({ id: "re_x", status: "succeeded", amount: 2800 });
    const out = await recoverPayment(db, stripe, intent, "late_after_release");
    expect(out).toMatchObject({ status: "refunded", alreadyResolved: true });
    expect(created).toHaveLength(0);
  });

  it("a retry of an unfinished case reuses the same key, so Stripe cannot refund twice", async () => {
    const { db } = makeDb({ existingStatus: "refund_requested" });
    const { stripe, created } = makeStripe({ id: "re_2", status: "succeeded", amount: 2800 });
    const out = await recoverPayment(db, stripe, intent, "late_after_release");
    expect(created[0]?.key).toBe("refund:payment-recovery:pi_late_1");
    expect(out.status).toBe("refunded");
  });

  it("when Stripe says the charge is already refunded, the refund is confirmed from Stripe's own list", async () => {
    const { db, calls } = makeDb({ existingStatus: "refund_requested" });
    const { stripe } = makeStripe({ throws: { code: "charge_already_refunded" } }, [{ id: "re_2", status: "succeeded", amount: 2800 }]);
    const out = await recoverPayment(db, stripe, intent, "late_after_release");
    expect(out).toMatchObject({ status: "refunded", refundId: "re_2" });
    expect(calls.find((c) => c.fn === "advance_payment_recovery")?.args).toMatchObject({ _to: "refunded", _refunded_cents: 2800 });
  });

  it("a refund that cannot be started is handed to staff and the buyer's case stays open", async () => {
    const { db, calls } = makeDb();
    const { stripe } = makeStripe({ throws: { code: "api_connection_error" } });
    const out = await recoverPayment(db, stripe, intent, "late_after_release");
    expect(out.status).toBe("needs_staff");
    expect(calls.find((c) => c.fn === "advance_payment_recovery")?.args["_to"]).toBe("needs_staff");
  });

  it("still refunds with the same key where the case tables are not installed, and says no case was recorded", async () => {
    const { db } = makeDb({ installed: false });
    const { stripe, created } = makeStripe({ id: "re_5", status: "succeeded", amount: 2800 });
    const out = await recoverPayment(db, stripe, intent, "order_missing");
    expect(out).toEqual({ recorded: false, status: "refunded", refundId: "re_5", alreadyResolved: false });
    expect(created[0]?.key).toBe(recoveryRefundKey("pi_late_1"));
  });

  it("does not ask to pull back a seller transfer that never happened", async () => {
    const { db } = makeDb();
    const { stripe, created } = makeStripe({ id: "re_6", status: "succeeded", amount: 2800 });
    await recoverPayment(db, stripe, { ...intent, hasSellerTransfer: false }, "duplicate_charge");
    expect(created[0]?.params).not.toHaveProperty("reverse_transfer");
  });
});

describe("late payment refund confirmation", () => {
  const waiting = async () => ({ id: "case-1", amount_cents: 2800 });
  it("completes a waiting case only when Stripe shows the full amount refunded", async () => {
    const { db, calls } = makeDb();
    const { stripe } = makeStripe({ id: "unused", status: "succeeded", amount: 0 }, [{ id: "re_2", status: "succeeded", amount: 2800 }]);
    expect(await confirmRecoveryRefund(db, stripe, waiting, "pi_late_1")).toBe(true);
    expect(calls[0]?.args).toMatchObject({ _case_id: "case-1", _to: "refunded", _refund_id: "re_2", _refunded_cents: 2800 });
  });
  it("leaves it open when the refund is still pending or only partial", async () => {
    for (const listed of [[{ id: "re_2", status: "pending", amount: 2800 }], [{ id: "re_2", status: "succeeded", amount: 500 }], []]) {
      const { db, calls } = makeDb();
      const { stripe } = makeStripe({ id: "unused", status: "succeeded", amount: 0 }, listed);
      expect(await confirmRecoveryRefund(db, stripe, waiting, "pi_late_1")).toBe(false);
      expect(calls).toHaveLength(0);
    }
  });
  it("does nothing when no case is waiting for that payment", async () => {
    const { db, calls } = makeDb();
    const { stripe } = makeStripe({ id: "unused", status: "succeeded", amount: 0 }, [{ id: "re_2", status: "succeeded", amount: 2800 }]);
    expect(await confirmRecoveryRefund(db, stripe, async () => null, "pi_other")).toBe(false);
    expect(calls).toHaveLength(0);
  });
});
