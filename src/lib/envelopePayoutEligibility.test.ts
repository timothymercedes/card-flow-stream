import { describe, expect, it } from "vitest";
import { envelopePayoutEligible } from "./envelopePayoutEligibility";

const mailedAtMs = Date.parse("2026-12-01T00:00:00Z");
const fourteenDaysLater = Date.parse("2026-12-15T00:00:00Z");

describe("approved untracked envelope payout timing", () => {
  it("waits four hours after buyer-confirmed receipt even before fourteen days", () => {
    const receipt = mailedAtMs + 86400000;
    expect(envelopePayoutEligible({ mailedAtMs, buyerConfirmedAtMs: receipt, nowMs: receipt + 4 * 3600000 - 1, blocked: false })).toBe(false);
    expect(envelopePayoutEligible({ mailedAtMs, buyerConfirmedAtMs: receipt, nowMs: receipt + 4 * 3600000, blocked: false })).toBe(true);
  });
  it("waits fourteen problem-free days plus four hours, not a millisecond earlier", () => {
    expect(envelopePayoutEligible({ mailedAtMs, buyerConfirmedAtMs: null, nowMs: fourteenDaysLater - 1, blocked: false })).toBe(false);
    expect(envelopePayoutEligible({ mailedAtMs, buyerConfirmedAtMs: null, nowMs: fourteenDaysLater, blocked: false })).toBe(false);
    expect(envelopePayoutEligible({ mailedAtMs, buyerConfirmedAtMs: null, nowMs: fourteenDaysLater + 4 * 3600000 - 1, blocked: false })).toBe(false);
    expect(envelopePayoutEligible({ mailedAtMs, buyerConfirmedAtMs: null, nowMs: fourteenDaysLater + 4 * 3600000, blocked: false })).toBe(true);
  });
  it("keeps reported problems and mandatory holds blocking both release paths", () => {
    expect(envelopePayoutEligible({ mailedAtMs, buyerConfirmedAtMs: null, nowMs: fourteenDaysLater, blocked: true })).toBe(false);
    expect(envelopePayoutEligible({ mailedAtMs, buyerConfirmedAtMs: mailedAtMs + 86400000, nowMs: fourteenDaysLater, blocked: true })).toBe(false);
  });
  it("cannot start the countdown without valid mailing evidence", () => {
    for (const invalid of [null, NaN, Infinity, fourteenDaysLater + 1]) {
      expect(envelopePayoutEligible({ mailedAtMs: invalid, buyerConfirmedAtMs: null, nowMs: fourteenDaysLater, blocked: false })).toBe(false);
    }
  });
  it("ignores future receipt evidence and receipt evidence predating mailing", () => {
    for (const invalid of [mailedAtMs - 1, mailedAtMs + 86400001, NaN]) {
      expect(envelopePayoutEligible({ mailedAtMs, buyerConfirmedAtMs: invalid, nowMs: mailedAtMs + 86400000, blocked: false })).toBe(false);
    }
  });
});