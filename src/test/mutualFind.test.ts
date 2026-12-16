import { describe, expect, it } from "vitest";
import { canConfirmFound, MUTUAL_FIND_REASONS } from "@/lib/pickupCenter";

const ready = { appointment: { id: "a" }, blockers: ["buyer_arrival", "seller_arrival"], safeExit: { status: "armed", otherCodeSet: true } };
describe("I've found the buyer/seller", () => {
  it("is offered once ID, selfies and both safety codes are done and arrival is still open", () => {
    expect(canConfirmFound(ready)).toBe(true);
  });
  it("needs an appointment, ID, both selfies and both Safe Exit codes", () => {
    expect(canConfirmFound({ ...ready, appointment: null })).toBe(false);
    expect(canConfirmFound({ ...ready, blockers: [...ready.blockers, "identity"] })).toBe(false);
    expect(canConfirmFound({ ...ready, blockers: [...ready.blockers, "liveness"] })).toBe(false);
    expect(canConfirmFound({ ...ready, safeExit: { status: "awaiting_code", otherCodeSet: true } })).toBe(false);
    expect(canConfirmFound({ ...ready, safeExit: { status: "armed", otherCodeSet: false } })).toBe(false);
  });
  it("is not offered while paused, disputed or once both have arrived", () => {
    expect(canConfirmFound({ ...ready, blockers: [...ready.blockers, "on_hold"] })).toBe(false);
    expect(canConfirmFound({ ...ready, blockers: [...ready.blockers, "dispute_open"] })).toBe(false);
    expect(canConfirmFound({ ...ready, blockers: [] })).toBe(false);
  });
  it("explains a contradicting precise GPS reading", () => {
    expect(MUTUAL_FIND_REASONS["location_conflict"]).toMatch(/GPS/);
  });
});
