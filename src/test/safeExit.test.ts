import { describe, expect, it } from "vitest";
import { attemptsMessage, safetyCodeProblem } from "@/lib/safeExit";
import { pickupStep, type PickupSummary } from "@/lib/pickupCenter";
import { orderStatusLine } from "@/lib/orderStatusLine";

const base: PickupSummary = {
  orderId: "o", title: "Item", role: "buyer", merchandiseCents: 500, protectionFeeCents: 10, deadlineAt: "2030-01-01T00:00:00Z", maxDeadlineAt: "2030-01-10T00:00:00Z",
  extensionAgreedByMe: false, extensionAgreedByOther: false, holdReason: null, cancelledAt: null, acceptedAt: null, pickedUpAt: null, codeExpiresAt: null,
  appointment: { id: "a", startsAt: "2030-01-01T00:00:00Z", status: "confirmed", proposedByMe: true, coordinationExtended: false }, proposal: null,
  blockers: ["buyer_arrival", "seller_arrival", "buyer_acceptance"], openCase: null,
};
const exit = (status: any, otherCodeSet = false) => ({ appointmentId: "a", startsAt: "2030-01-01T00:00:00Z", windowOpen: true, status, attemptsLeft: 3, meetingEndedAt: null, otherCodeSet, otherConfirmed: false });

describe("PullBid Safe Exit", () => {
  it("refuses codes that are not 6 digits or are predictable", () => {
    expect(safetyCodeProblem("12345")).not.toBeNull();
    expect(safetyCodeProblem("111111")).not.toBeNull();
    expect(safetyCodeProblem("123456")).not.toBeNull();
    expect(safetyCodeProblem("482913")).toBeNull();
  });
  it("counts down attempts: two, one, then locked", () => {
    expect(attemptsMessage(2)).toContain("2 attempts");
    expect(attemptsMessage(1)).toContain("1 attempt remaining");
    expect(attemptsMessage(0)).toContain("No attempts left");
  });
  it("arrival waits until both safety codes exist", () => {
    expect(pickupStep({ ...base, safeExit: exit("awaiting_code") })).toBe("safety_code");
    expect(pickupStep({ ...base, safeExit: exit("armed", false) })).toBe("safety_code");
    expect(pickupStep({ ...base, safeExit: exit("armed", true) })).toBe("arrive");
  });
  it("a due safe-departure check comes first, even after completion or cancellation", () => {
    expect(pickupStep({ ...base, pickedUpAt: "2030-01-01T00:30:00Z", safeExit: exit("due", true) })).toBe("safe_exit");
    expect(pickupStep({ ...base, cancelledAt: "2030-01-01T00:30:00Z", safeExit: exit("locked", true) })).toBe("safe_exit");
    expect(pickupStep({ ...base, pickedUpAt: "2030-01-01T00:30:00Z", safeExit: exit("confirmed", true) })).toBe("complete");
  });
  it("pickup orders are never labelled as needing shipping", () => {
    expect(orderStatusLine({ status: "pending", payment_status: "paid" }, "seller", true).label).toBe("Paid — Local Pickup");
    expect(orderStatusLine({ status: "pending", payment_status: "paid" }, "seller").label).toBe("Paid — needs shipping");
  });
});
