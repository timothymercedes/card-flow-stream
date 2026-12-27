import { describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { marketplaceCheckoutOptions } from "./marketplaceCheckoutOptions";
import { marketplaceCustomer } from "./marketplaceCustomer.server";

describe("buyer-controlled card checkout", () => {
  it("offers saving rather than forcing future-use authorization", () => {
    const options = marketplaceCheckoutOptions();
    expect(options.saved_payment_method_options.payment_method_save).toBe("enabled");
    expect(options).not.toHaveProperty("payment_intent_data.setup_future_usage");
    expect(options.saved_payment_method_options.allow_redisplay_filters).toEqual(["always"]);
  });
  it("keeps card wallets eligible without Link or alternative-payment clutter", () => {
    const options = marketplaceCheckoutOptions();
    expect(options.payment_method_types).toEqual(["card"]);
    expect(options.wallet_options.link.display).toBe("never");
    expect(options).not.toHaveProperty("excluded_payment_method_types");
  });
});

function provider(saved: Record<string, unknown>, found: Record<string, unknown>[] = []) {
  const customers = {
    retrieve: vi.fn(async () => saved),
    search: vi.fn(async () => ({ data: found, has_more: false })),
    create: vi.fn(async () => ({ id: "cus_new" })),
  };
  return { customers, stripe: { customers } as unknown as Stripe };
}
describe("checkout saved-card ownership", () => {
  it("reuses the caller's existing saved-card Customer without creating another", async () => {
    const p = provider({ id: "cus_saved", metadata: { user_id: "buyer" } });
    expect(await marketplaceCustomer(p.stripe, "buyer", null, "live", "cus_saved")).toBe("cus_saved");
    expect(p.customers.create).not.toHaveBeenCalled();
    expect(p.customers.search).not.toHaveBeenCalled();
  });
  it.each([
    { id: "cus_other", metadata: { user_id: "other" } },
    { id: "cus_conflict", metadata: { user_id: "buyer", userId: "other" } },
    { id: "cus_deleted", deleted: true },
  ])("refuses a foreign, conflicting or deleted saved Customer", async (saved) => {
    const p = provider(saved);
    await expect(marketplaceCustomer(p.stripe, "buyer", null, "live", "cus_other")).rejects.toThrow("ownership");
    expect(p.customers.create).not.toHaveBeenCalled();
  });
  it("never retrieves a production saved card when checkout is sandbox", async () => {
    const p = provider({}, [{ id: "cus_test", created: 1, metadata: { userId: "buyer" } }]);
    expect(await marketplaceCustomer(p.stripe, "buyer", null, "sandbox", "cus_live")).toBe("cus_test");
    expect(p.customers.retrieve).not.toHaveBeenCalled();
  });
  it("never adopts a customer merely because their email matches", async () => {
    const p = provider({}, [{ id: "cus_other", created: 1, metadata: { userId: "other" } }]);
    expect(await marketplaceCustomer(p.stripe, "buyer", "same@example.test", "sandbox", null)).toBe("cus_new");
    expect(p.customers.create).toHaveBeenCalledWith(
      { email: "same@example.test", metadata: { userId: "buyer" } },
      expect.objectContaining({ idempotencyKey: "customer:sandbox:buyer" }),
    );
  });
  it("chooses a stable oldest owned customer on retries", async () => {
    const p = provider({}, [
      { id: "cus_z", created: 2, metadata: { userId: "buyer" } },
      { id: "cus_a", created: 2, metadata: { userId: "buyer" } },
    ]);
    expect(await marketplaceCustomer(p.stripe, "buyer", null, "sandbox", null)).toBe("cus_a");
  });
});