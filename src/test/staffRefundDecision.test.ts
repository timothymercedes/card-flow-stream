import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { staffRefundStep } from "@/lib/orderRequests";
import { isOwnPurchase, OWN_PURCHASE_REFUSAL } from "@/lib/staffConflict";
import { lockHoldsMoney, lockReleaseProblem } from "@/lib/payoutLocks";

describe("Owner and Admin decide escalated refunds", () => {
  it("approving an order not yet sent cancels it, refund first", () => {
    expect(staffRefundStep("approve", { paid: true, status: "pending" })).toBe("cancel");
    expect(staffRefundStep("approve", { paid: false, status: "pending" })).toBe("cancel");
  });
  it("approving a sent or delivered order refunds it and keeps its status", () => {
    expect(staffRefundStep("approve", { paid: true, status: "shipped" })).toBe("refund");
    expect(staffRefundStep("approve", { paid: true, status: "delivered" })).toBe("refund");
  });
  it("denying or only resolving never moves money", () => {
    for (const status of ["pending", "shipped", "delivered"]) {
      expect(staffRefundStep("deny", { paid: true, status })).toBe("none");
      expect(staffRefundStep("resolve", { paid: true, status })).toBe("none");
    }
  });
  it("a staff member never decides the refund of their own purchase", () => {
    expect(isOwnPurchase("staff", "staff")).toBe(true);
    expect(isOwnPurchase("staff", "buyer")).toBe(false);
    expect(isOwnPurchase(null, null)).toBe(false);
    expect(OWN_PURCHASE_REFUSAL).toContain("another authorized person");
  });
  it("both refund actions apply the staff rules whenever the caller is not the seller", () => {
    const src = readFileSync("src/lib/order-actions.functions.ts", "utf8");
    expect(src).toContain("if (!ownSale) await assertStaffMayDecideRefund(context.supabase, userId, (order as any).buyer_id);");
    expect(src).toContain("if (!isSeller) await assertStaffMayDecideRefund(context.supabase, userId, (order as any).buyer_id);");
    expect(src.indexOf("assertStaffMayDecideRefund(context.supabase")).toBeLessThan(src.indexOf("paymentStatus = await refundOrderIfPaid"));
  });
});

describe("releasing a settled payout lock", () => {
  it("only a paid, unrefunded order still holds money", () => {
    expect(lockHoldsMoney({ payment_status: "paid", refunded_amount: 0 })).toBe(true);
    expect(lockHoldsMoney({ payment_status: "paid", refunded_amount: null })).toBe(true);
    expect(lockHoldsMoney({ payment_status: "refunded", refunded_amount: 33.98 })).toBe(false);
    expect(lockHoldsMoney({ payment_status: "paid", refunded_amount: 2 })).toBe(false);
    expect(lockHoldsMoney(null)).toBe(false);
  });
  it("is refused on the staff member's own sale, on a lock that holds money, and without a reason", () => {
    const ok = { viewerId: "admin", sellerId: "seller", holdsMoney: false, reason: "refund settled in May" };
    expect(lockReleaseProblem(ok)).toBeNull();
    expect(lockReleaseProblem({ ...ok, viewerId: "seller" })).toContain("your own sale");
    expect(lockReleaseProblem({ ...ok, holdsMoney: true })).toContain("still holds money");
    expect(lockReleaseProblem({ ...ok, reason: " x " })).toContain("short reason");
  });
});
