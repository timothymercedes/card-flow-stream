import { describe, expect, it } from "vitest";
import { CONNECTED_TEST_EVENTS, PLATFORM_TEST_EVENTS, configuredTestSecrets, decideTestNotice } from "./testWebhookSource";

describe("test notice signing secrets", () => {
  it("reads each destination's own secret", () => {
    expect(configuredTestSecrets({ STRIPE_TEST_PLATFORM_WEBHOOK_SECRET: "whsec_a", STRIPE_TEST_WEBHOOK_SECRET: "whsec_b" }))
      .toEqual([{ source: "platform", secret: "whsec_a" }, { source: "connected", secret: "whsec_b" }]);
  });
  it("keeps the existing seller-account secret working alone", () => {
    expect(configuredTestSecrets({ STRIPE_TEST_WEBHOOK_SECRET: "whsec_b" })).toEqual([{ source: "connected", secret: "whsec_b" }]);
  });
  it("refuses one value stored under both names", () => {
    expect(configuredTestSecrets({ STRIPE_TEST_PLATFORM_WEBHOOK_SECRET: "whsec_a", STRIPE_TEST_WEBHOOK_SECRET: "whsec_a" })).toEqual([]);
  });
  it("has none when nothing is set", () => { expect(configuredTestSecrets({})).toEqual([]); });
});

describe("test notice source", () => {
  it("lets every listed payment event through on the payment secret only", () => {
    for (const type of PLATFORM_TEST_EVENTS) {
      expect(decideTestNotice("platform", { type })).toEqual({ action: "payment" });
      expect(decideTestNotice("connected", { type }).action).toBe("refuse");
    }
  });
  it("lets every listed seller-account event through on the seller-account secret only", () => {
    for (const type of CONNECTED_TEST_EVENTS) {
      const d = decideTestNotice("connected", { type, account: "acct_1TestSeller" });
      expect(d.action).toBe(type.startsWith("payout.") ? "payout" : "seller_account");
      expect(decideTestNotice("platform", { type, account: "acct_1TestSeller" }).action).toBe("refuse");
    }
  });
  it("never treats the Owner's own account state or bank payout as a seller's", () => {
    expect(decideTestNotice("platform", { type: "account.updated" }).action).toBe("ignore");
    expect(decideTestNotice("platform", { type: "payout.paid" }).action).toBe("ignore");
  });
  it("refuses a seller-account notice with a malformed account", () => {
    expect(decideTestNotice("connected", { type: "payout.paid", account: "acct_x; drop" }).action).toBe("refuse");
  });
  it("acknowledges other seller-account events without acting", () => {
    expect(decideTestNotice("connected", { type: "payment_intent.succeeded", account: "acct_1TestSeller" }).action).toBe("ignore");
  });
});
