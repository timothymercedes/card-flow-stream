import { describe, expect, it } from "vitest";
import { addressSnapshot, pickReturnAddress, profileToReturnAddress, returnAddressProblem, NO_RETURN_ADDRESS, RETURN_ADDRESS_GONE, type SavedReturnAddressRow } from "./returnAddresses";
import { deliveryAddressLocked, sellerShippingStages, SHIPPING_STAGES } from "./shippingStages";
import { addressCorrectionProblem } from "./orderAddressCorrection";
import { quotedFromSelectedAddress, quoteOlderThanCorrection } from "./shippoRateBinding";

const row = (over: Partial<SavedReturnAddressRow>): SavedReturnAddressRow => ({ id: "a", label: "Home", name: "Sam Seller", street1: "1 Main St", street2: null, city: "Buffalo", state: "NY", zip: "14201", country: "US", phone: null, is_default: false, validated_at: "2026-12-25T00:00:00Z", ...over });
const profile = { full_name: "Sam Seller", address_line1: "5 Profile Rd", address_city: "Buffalo", address_state: "NY", address_zip: "14202", address_country: "US" };

describe("seller return address", () => {
  it("uses the address the seller picked for this label", () => {
    const r = pickReturnAddress([row({ id: "a", is_default: true }), row({ id: "b", street1: "9 Shop Rd" })], profile, "b");
    expect(r.address?.street1).toBe("9 Shop Rd");
  });
  it("uses the default saved address when none is picked", () => {
    expect(pickReturnAddress([row({ id: "a" }), row({ id: "b", is_default: true, street1: "9 Shop Rd" })], profile).address?.id).toBe("b");
  });
  it("uses the profile address only when no address is saved", () => {
    expect(pickReturnAddress([], profile).address).toMatchObject({ source: "profile", street1: "5 Profile Rd" });
    expect(pickReturnAddress([row({ id: "a" })], profile).address?.source).toBe("saved");
  });
  it("requires an address before postage: there is no company fallback", () => {
    expect(pickReturnAddress([], null)).toEqual({ address: null, problem: NO_RETURN_ADDRESS });
    expect(pickReturnAddress([], { full_name: "Sam", address_line1: "", address_zip: "14201" })).toEqual({ address: null, problem: NO_RETURN_ADDRESS });
    expect(profileToReturnAddress({ address_line1: "1 Main St" })).toBeNull();
  });
  it("refuses a picked address that was removed instead of swapping in another", () => {
    expect(pickReturnAddress([row({ id: "a", is_default: true })], profile, "gone")).toEqual({ address: null, problem: RETURN_ADDRESS_GONE });
    expect(pickReturnAddress([row({ id: "a", archived_at: "2026-12-25T00:00:00Z" })], profile, "a").problem).toBe(RETURN_ADDRESS_GONE);
  });
  it("asks which address when several are saved and none is the default", () => {
    expect(pickReturnAddress([row({ id: "a" }), row({ id: "b" })], profile).address).toBeNull();
  });
  it("rejects an incomplete or malformed address", () => {
    expect(returnAddressProblem({ name: "Sam", street1: "1 Main St", city: "Buffalo", state: "NY", zip: "7162912416", country: "US" })).toBe("Enter a valid ZIP code.");
    expect(returnAddressProblem({ name: "Sam", street1: "1 Main St", city: "Buffalo", state: "NY", zip: "14201", country: "US" })).toBeNull();
  });
  it("keeps postal lines only on the permanent record", () => {
    expect(addressSnapshot({ name: "Sam", street1: "1 Main St", city: "Buffalo", state: "NY", zip: "14201", country: "US", phone: "555", email: "s@x.com" } as never)).toEqual({ name: "Sam", street1: "1 Main St", city: "Buffalo", state: "NY", zip: "14201", country: "US" });
  });
});

describe("six shipping stages", () => {
  const keys = (o: Parameters<typeof sellerShippingStages>[0], ui = {}) => sellerShippingStages(o, ui).map((s) => `${s.key}:${s.state}`);
  it("has exactly six stages in the Owner's order", () => {
    expect(SHIPPING_STAGES.map((s) => s.label)).toEqual(["Order Received", "Prepare Package", "Generate Shipping Label", "Print & Attach Label", "Scan Package", "Drop-Off & Carrier Acceptance"]);
  });
  it("a paid order with no label waits at Prepare Package", () => {
    expect(keys({ payment_status: "paid", status: "pending" })).toEqual(["received:done", "prepare:current", "label:todo", "print:todo", "scan:todo", "dropoff:todo"]);
  });
  it("once the package is prepared the next step is Generate Shipping Label", () => {
    expect(keys({ payment_status: "paid" }, { preparing: true })[2]).toBe("label:current");
  });
  it("a generated label moves the order to Print & Attach Label", () => {
    expect(keys({ payment_status: "paid", label_url: "https://x/label.pdf" })).toEqual(["received:done", "prepare:done", "label:done", "print:current", "scan:todo", "dropoff:todo"]);
  });
  it("a scanned package waits for drop-off, and a carrier scan completes it", () => {
    expect(keys({ payment_status: "paid", label_url: "u", dropoff_scanned_at: "2026-12-25T00:00:00Z" })[5]).toBe("dropoff:current");
    expect(keys({ payment_status: "paid", label_url: "u", first_scan_at: "2026-12-25T00:00:00Z" }).every((k) => k.endsWith(":done"))).toBe(true);
  });
  it("printed envelope postage moves the order to Print & Attach Label, and confirming it was mailed completes every step", () => {
    expect(keys({ payment_status: "paid" }, { postagePrinted: true })).toEqual(["received:done", "prepare:done", "label:done", "print:current", "scan:todo", "dropoff:todo"]);
    expect(keys({ payment_status: "paid", envelope_mailed_at: "2026-12-25T00:00:00Z" }).every((k) => k.endsWith(":done"))).toBe(true);
  });
  it("follows the package's recorded status: ready for drop-off waits on the carrier, delivered completes it", () => {
    expect(keys({ payment_status: "paid", label_url: "u", prep_status: "ready_for_dropoff" })).toEqual(["received:done", "prepare:done", "label:done", "print:done", "scan:done", "dropoff:current"]);
    expect(keys({ payment_status: "paid", label_url: "u", carrier_delivered_at: "2026-12-26T00:00:00Z" }).every((k) => k.endsWith(":done"))).toBe(true);
    expect(keys({ payment_status: "paid", label_url: "u", shipping_status: "delivered" }).every((k) => k.endsWith(":done"))).toBe(true);
  });
  it("shows nothing for an unpaid, cancelled or refunded order", () => {
    expect(sellerShippingStages({ payment_status: "pending" })).toEqual([]);
    expect(sellerShippingStages({ payment_status: "paid", status: "refunded" })).toEqual([]);
  });
});

describe("delivery address lock", () => {
  const order = { buyer_id: "b", payment_status: "paid", status: "pending", tracking_number: null, label_transaction_id: null, ship_state: "NY", ship_country: "US" };
  it("lets the buyer correct the address before a label exists", () => {
    expect(addressCorrectionProblem(order, "b", "NY", "US")).toBeNull();
    expect(deliveryAddressLocked({ payment_status: "paid" })).toBe(false);
  });
  it("locks the address once a label is generated or its purchase has started, envelopes included", () => {
    const locked = "This order can no longer change its delivery address.";
    expect(addressCorrectionProblem({ ...order, label_url: "https://x/label.pdf" }, "b", "NY", "US")).toBe(locked);
    expect(addressCorrectionProblem({ ...order, label_purchase_started_at: "2026-12-25T00:00:00Z" }, "b", "NY", "US")).toBe(locked);
    expect(addressCorrectionProblem({ ...order, envelope_mailed_at: "2026-12-25T00:00:00Z" }, "b", "NY", "US")).toBe(locked);
    expect(addressCorrectionProblem({ ...order, tracking_number: "9400" }, "b", "NY", "US")).toBe(locked);
  });
});

describe("a quote is bought only for the addresses it was made for", () => {
  it("refuses a quote made from another return address in the same ZIP", () => {
    expect(quotedFromSelectedAddress("1 Main St", "9 Shop Rd")).toBe(false);
    expect(quotedFromSelectedAddress("1 MAIN ST.", "1 Main St")).toBe(true);
    expect(quotedFromSelectedAddress(null, "1 Main St")).toBe(false);
  });
  it("refuses a quote made before the buyer corrected the delivery address", () => {
    expect(quoteOlderThanCorrection("2026-12-25T10:00:00Z", "2026-12-25T10:05:00Z")).toBe(true);
    expect(quoteOlderThanCorrection("2026-12-25T10:10:00Z", "2026-12-25T10:05:00Z")).toBe(false);
    expect(quoteOlderThanCorrection("2026-12-25T10:00:00Z", null)).toBe(false);
    expect(quoteOlderThanCorrection(null, "2026-12-25T10:05:00Z")).toBe(true);
  });
});
