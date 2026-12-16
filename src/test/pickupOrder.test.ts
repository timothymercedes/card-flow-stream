import { describe, expect, it } from "vitest";
import { addressLine, isLocalPickupOrder } from "@/lib/pickupOrder";
import { orderStatusLine } from "@/lib/orderStatusLine";

const pickupOrder = { id: "o1", ship_name: "Local Pickup", ship_address: "In-person handover (no shipping)" };

describe("Local Pickup orders are never shipping work", () => {
  it("recognises a pickup order before its pickup details have loaded", () => {
    expect(isLocalPickupOrder(pickupOrder, {})).toBe(true);
    expect(orderStatusLine({ status: "pending", payment_status: "paid" }, "buyer", isLocalPickupOrder(pickupOrder)).label).toBe("Paid — Local Pickup");
  });
  it("keeps ordinary shipping orders as shipping orders", () => {
    expect(isLocalPickupOrder({ id: "o2", ship_name: "Test Buyer", ship_address: "123 Test Street" }, {})).toBe(false);
    expect(isLocalPickupOrder({ id: "o2" }, { o2: {} })).toBe(true);
  });
  it("never prints missing address parts as null", () => {
    expect(addressLine(["Buffalo", null, "", "null"])).toBe("Buffalo");
  });
});
