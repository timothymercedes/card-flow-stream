import { describe, expect, it } from "vitest";
import { appointmentTimePassed, effectiveDeadline, pickupStep, type PickupSummary } from "@/lib/pickupCenter";
const start = Date.parse("2030-01-01T12:00:00Z");
const base: PickupSummary = {
  orderId: "o", title: "Item", role: "buyer", merchandiseCents: 500, protectionFeeCents: 10, deadlineAt: "2030-01-05T00:00:00Z", maxDeadlineAt: "2030-01-12T00:00:00Z",
  extensionAgreedByMe: false, extensionAgreedByOther: false, holdReason: null, cancelledAt: null, acceptedAt: null, pickedUpAt: null, codeExpiresAt: null,
  appointment: { id: "a", startsAt: "2030-01-01T12:00:00Z", status: "confirmed", proposedByMe: false, coordinationExtended: false }, proposal: null,
  blockers: ["liveness", "buyer_arrival", "seller_arrival", "buyer_acceptance"], openCase: null,
  progress: { myLive: false, otherLive: false, myArrived: false, otherArrived: false },
};
const late = start + 48*60*60_000;
describe("Confirmed appointment coordinates but never expires", () => {
  it("keeps pickup usable when neither participant arrived, even days late", () => {
    expect(appointmentTimePassed(base, late)).toBe(true);
    expect(pickupStep(base, late)).toBe("live_check");
  });
  it("asks only the participant missing their selfie", () => {
    expect(pickupStep({ ...base, progress: { ...base.progress!, myLive: true } }, late)).toBe("wait_live");
    expect(pickupStep({ ...base, progress: { ...base.progress!, otherLive: true } }, late)).toBe("live_check");
  });
  it("lets one participant wait and the other arrive late", () => {
    const p = { ...base, blockers: ["seller_arrival", "buyer_acceptance"], progress: { myLive: true, otherLive: true, myArrived: true, otherArrived: false } };
    expect(pickupStep(p, late)).toBe("wait_other");
    expect(pickupStep({ ...p, role: "seller" }, late)).toBe("arrive");
  });
  it("never interrupts inspection or handover when both have arrived", () => {
    const p = { ...base, blockers: ["buyer_acceptance"], progress: { myLive: true, otherLive: true, myArrived: true, otherArrived: true } };
    expect(pickupStep(p, late)).toBe("inspect");
    expect(pickupStep({ ...p, acceptedAt: new Date(late).toISOString(), codeExpiresAt: new Date(late+60_000).toISOString() }, late)).toBe("handover");
  });
  it("does not replace a confirmed appointment just because another time was proposed", () => {
    const proposal = { ...base.appointment!, id: "b", status: "proposed" as const };
    expect(pickupStep({ ...base, proposal }, late)).toBe("live_check");
    expect(pickupStep({ ...base, appointment: null, proposal }, late)).toBe("answer");
  });
  it("still honors explicit closure and holds", () => {
    expect(pickupStep({ ...base, cancelledAt: new Date(late).toISOString() }, late)).toBe("closed");
    expect(pickupStep({ ...base, holdReason: "safety" }, late)).toBe("paused");
    expect(pickupStep({ ...base, pickedUpAt: new Date(late).toISOString() }, late)).toBe("complete");
    expect(pickupStep({ ...base, appointment: null, postponedAt: new Date(late).toISOString() }, late)).toBe("schedule");
  });
  it("uses extended initial scheduling deadline only when both agree", () => {
    expect(effectiveDeadline(base)).toBe(base.deadlineAt);
    expect(effectiveDeadline({ ...base, extensionAgreedByMe: true })).toBe(base.deadlineAt);
    expect(effectiveDeadline({ ...base, extensionAgreedByMe: true, extensionAgreedByOther: true })).toBe(base.maxDeadlineAt);
  });
});
