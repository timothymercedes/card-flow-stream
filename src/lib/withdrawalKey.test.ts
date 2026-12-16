import { describe, expect, it } from "vitest";
import { isUnansweredFailure, settleWithdrawalKey, withdrawalRetryKey } from "./withdrawalKey";

describe("withdrawal retry key", () => {
  it("repeats the same key for the same amount until the request is answered", () => {
    let n = 0; const make = () => `key-${++n}`;
    const a = withdrawalRetryKey(5000, 1000, make);
    expect(withdrawalRetryKey(5000, 2000, make)).toBe(a);
    settleWithdrawalKey(5000);
    expect(withdrawalRetryKey(5000, 3000, make)).not.toBe(a);
    settleWithdrawalKey(5000);
  });
  it("uses a different key for a different amount and after ten minutes", () => {
    let n = 0; const make = () => `k-${++n}`;
    const a = withdrawalRetryKey(700, 0, make);
    expect(withdrawalRetryKey(800, 0, make)).not.toBe(a);
    expect(withdrawalRetryKey(700, 10 * 60 * 1000, make)).not.toBe(a);
    settleWithdrawalKey(700); settleWithdrawalKey(800);
  });
  it("keeps the key only when the server never answered", () => {
    expect(isUnansweredFailure(new Error("Failed to fetch"))).toBe(true);
    expect(isUnansweredFailure(new Error("Requested 5000 cents exceeds available balance 0 cents."))).toBe(false);
  });
});
