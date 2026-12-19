import { describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { createLiveWinCheckout } from "../lib/liveWinCheckoutRetry.server";

const key = "checkout:v2:sandbox:buyer:order:1000";
const params: Stripe.Checkout.SessionCreateParams = {
  customer: "cus_buyer", expires_at: 5000, return_url: "https://example.com/orders",
  metadata: { userId: "buyer", order_ids: "order" },
};
const original = {
  id: "cs_original", expires_at: 4930, return_url: params.return_url,
  metadata: params.metadata,
} as Stripe.Checkout.Session;
function idempotencyError() { return Object.assign(new Error("Parameters differ"), { type: "StripeIdempotencyError" }); }
function client(rows = [original]) {
  const create = vi.fn().mockRejectedValueOnce(idempotencyError()).mockResolvedValue(original);
  const list = vi.fn().mockResolvedValue({ data: rows });
  return { create, list } as unknown as Pick<Stripe["checkout"]["sessions"], "create" | "list">;
}

describe("Live win checkout reopening without a second payable session", () => {
  it("retains the first expiry and exact key when reopening later", async () => {
    const sessions = client();
    expect(await createLiveWinCheckout(sessions, params, key)).toBe(original);
    expect(sessions.create).toHaveBeenNthCalledWith(2, { ...params, expires_at: 4930 }, { idempotencyKey: key });
    expect(sessions.list).toHaveBeenCalledWith({ customer: "cus_buyer", limit: 100 });
  });
  it("creates the first page once, without a lookup", async () => {
    const sessions = client();
    vi.mocked(sessions.create).mockReset().mockResolvedValue(original as never);
    expect(await createLiveWinCheckout(sessions, params, key)).toBe(original);
    expect(sessions.create).toHaveBeenCalledOnce();
    expect(sessions.list).not.toHaveBeenCalled();
  });
  it.each([
    { ...original, metadata: { ...original.metadata, userId: "other" } },
    { ...original, metadata: { ...original.metadata, order_ids: "other" } },
    { ...original, return_url: "https://example.com/other" },
    { ...original, expires_at: 6000 },
    { ...original, expires_at: -90000 },
  ])("refuses unrelated or stale sessions instead of changing the key", async row => {
    const sessions = client([row as Stripe.Checkout.Session]);
    await expect(createLiveWinCheckout(sessions, params, key)).rejects.toThrow("Parameters differ");
    expect(sessions.create).toHaveBeenCalledOnce();
  });
  it("lets Stripe reject changed amounts or other parameters under the original key", async () => {
    const sessions = client();
    vi.mocked(sessions.create).mockRejectedValue(idempotencyError());
    await expect(createLiveWinCheckout(sessions, params, key)).rejects.toThrow("Parameters differ");
    expect(sessions.create).toHaveBeenCalledTimes(2);
  });
  it("never retries a non-idempotency failure", async () => {
    const sessions = client();
    vi.mocked(sessions.create).mockReset().mockRejectedValue(new Error("Unavailable"));
    await expect(createLiveWinCheckout(sessions, params, key)).rejects.toThrow("Unavailable");
    expect(sessions.list).not.toHaveBeenCalled();
  });
});