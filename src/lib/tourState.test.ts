import { describe, expect, it } from "vitest";
import { EMPTY_TOUR_STATE, legacyTourState, mergeTourState, normalizeTourState, tourSeen, withTourSeen, withToursReset } from "./tourState";

const store = (rows: Record<string, string>) => ({ length: Object.keys(rows).length, key: (i: number) => Object.keys(rows)[i] ?? null, getItem: (k: string) => rows[k] ?? null, setItem: () => {}, removeItem: () => {} });

describe("Tour Guide dismissals follow the account", () => {
  it("a tour dismissed on one device counts as dismissed on another", () => {
    const phone = withTourSeen(EMPTY_TOUR_STATE, "seller-welcome", 1000);
    const laptop = withTourSeen(EMPTY_TOUR_STATE, "flex-welcome", 2000);
    const merged = mergeTourState(phone, laptop);
    expect(tourSeen(merged, "seller-welcome")).toBe(true);
    expect(tourSeen(merged, "flex-welcome")).toBe(true);
    expect(tourSeen(merged, "buyer-welcome")).toBe(false);
  });
  it("Reset all tutorials clears every dismissal, including ones another device still remembers", () => {
    const account = withToursReset(withTourSeen(EMPTY_TOUR_STATE, "seller-welcome", 1000), 5000);
    const staleDevice = withTourSeen(EMPTY_TOUR_STATE, "seller-welcome", 1000);
    expect(tourSeen(mergeTourState(account, staleDevice), "seller-welcome")).toBe(false);
  });
  it("a tour dismissed again after a reset stays dismissed", () => {
    const state = withTourSeen(withToursReset(EMPTY_TOUR_STATE, 5000), "seller-welcome", 6000);
    expect(tourSeen(mergeTourState(state, withToursReset(EMPTY_TOUR_STATE, 5000)), "seller-welcome")).toBe(true);
  });
  it("dismissals remembered only by the device before this change are carried over, and a reset still clears them", () => {
    const uid = "11111111-1111-4111-8111-111111111111";
    const legacy = legacyTourState(store({ [`pbl_tour_v3_${uid}_seller-welcome`]: "1", "pbl_tour_v3_any_obs-connect": "1", "pbl_tour_v3_other-user_x": "1", unrelated: "1" }), uid);
    expect(Object.keys(legacy.seen).sort()).toEqual(["obs-connect", "seller-welcome"]);
    expect(tourSeen(mergeTourState(legacy, withToursReset(EMPTY_TOUR_STATE, 10)), "obs-connect")).toBe(false);
  });
  it("malformed saved data never counts as a dismissal", () => {
    expect(normalizeTourState({ seen: { "<script>": 5, ok: "yes", "fine-id": 7 }, resetAt: "x" })).toEqual({ seen: { "fine-id": 7 }, resetAt: 0 });
    expect(normalizeTourState(null)).toEqual(EMPTY_TOUR_STATE);
  });
});
