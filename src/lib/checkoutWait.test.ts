import { describe, expect, it } from "vitest";
import { checkoutWaitStage, DELIVERY_CHECK_LIMIT_MS, PAYMENT_SLOW_MS, PAYMENT_STALLED_MS } from "./checkoutWait";

describe("checkout never waits silently", () => {
  it("explains a slow payment form before it offers Try again", () => {
    expect(checkoutWaitStage(0)).toBe("preparing");
    expect(checkoutWaitStage(PAYMENT_SLOW_MS)).toBe("slow");
    expect(checkoutWaitStage(PAYMENT_STALLED_MS - 1)).toBe("slow");
    expect(checkoutWaitStage(PAYMENT_STALLED_MS)).toBe("stalled");
  });
  it("gives up on the carrier check well before a buyer would leave", () => {
    expect(DELIVERY_CHECK_LIMIT_MS).toBeLessThanOrEqual(15_000);
    expect(PAYMENT_SLOW_MS).toBeLessThan(PAYMENT_STALLED_MS);
  });
});
