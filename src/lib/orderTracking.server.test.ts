import { describe, expect, it, vi } from "vitest";
import { registerSellerOrderTracking } from "./orderTracking.server";

const SELLER = "11111111-1111-4111-8111-111111111111";
const ORDER = "22222222-2222-4222-8222-222222222222";

function deps(order: any, registerOk = true) {
  return {
    readOrder: vi.fn(async () => order),
    register: vi.fn(async () => registerOk),
    logEvent: vi.fn(async () => {}),
  };
}

describe("turning on carrier updates for a seller-typed tracking number", () => {
  it("subscribes the saved number with the order id so scans reach this order", async () => {
    const d = deps({ id: ORDER, seller_id: SELLER, tracking_number: "9400111899223817426912", carrier: "USPS" });
    await expect(registerSellerOrderTracking(d, SELLER, ORDER)).resolves.toEqual({ status: "registered" });
    expect(d.register).toHaveBeenCalledWith("usps", "9400111899223817426912", ORDER);
  });
  it("refuses anyone who is not the order's seller", async () => {
    const d = deps({ id: ORDER, seller_id: SELLER, tracking_number: "1Z999AA10123456784", carrier: "UPS" });
    await expect(registerSellerOrderTracking(d, "33333333-3333-4333-8333-333333333333", ORDER)).rejects.toThrow("Order not found");
    expect(d.register).not.toHaveBeenCalled();
  });
  it("refuses a missing order", async () => {
    const d = deps(null);
    await expect(registerSellerOrderTracking(d, SELLER, ORDER)).rejects.toThrow("Order not found");
  });
  it("says so when the carrier can't be followed, without calling the carrier service", async () => {
    const d = deps({ id: ORDER, seller_id: SELLER, tracking_number: "XX12345678", carrier: "Other" });
    await expect(registerSellerOrderTracking(d, SELLER, ORDER)).resolves.toEqual({ status: "unsupported_carrier" });
    expect(d.register).not.toHaveBeenCalled();
  });
  it("reports a carrier-service failure instead of claiming success", async () => {
    const d = deps({ id: ORDER, seller_id: SELLER, tracking_number: "1Z999AA10123456784", carrier: null }, false);
    await expect(registerSellerOrderTracking(d, SELLER, ORDER)).resolves.toEqual({ status: "provider_failed" });
    expect(d.register).toHaveBeenCalledWith("ups", "1Z999AA10123456784", ORDER);
  });
  it("does nothing when the order has no tracking number", async () => {
    const d = deps({ id: ORDER, seller_id: SELLER, tracking_number: null, carrier: "USPS" });
    await expect(registerSellerOrderTracking(d, SELLER, ORDER)).resolves.toEqual({ status: "no_tracking" });
    expect(d.register).not.toHaveBeenCalled();
  });
  it("does not call the carrier service in test mode, and says so", async () => {
    const d = { ...deps({ id: ORDER, seller_id: SELLER, tracking_number: "9400111899223817426912", carrier: "USPS" }), testMode: true };
    await expect(registerSellerOrderTracking(d, SELLER, ORDER)).resolves.toEqual({ status: "test_mode" });
    expect(d.register).not.toHaveBeenCalled();
  });
});
