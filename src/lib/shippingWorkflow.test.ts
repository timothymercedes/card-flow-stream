import { describe, expect, it } from "vitest";
import { addressSnapshot, pickReturnAddress, profileToReturnAddress, returnAddressProblem, NO_RETURN_ADDRESS, RETURN_ADDRESS_GONE, type SavedReturnAddressRow } from "./returnAddresses";
import { deliveryAddressLocked, sellerShippingActions, sellerShippingStages, sellerLabelAccessProblem, SHIPPING_STAGES } from "./shippingStages";
import { addressCorrectionProblem, ADDRESS_CORRECTION_MESSAGES } from "./orderAddressCorrection";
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
    expect(keys({ payment_status: "paid", packed_at: "2026-12-25T00:00:00Z", label_url: "https://x/label.pdf" })).toEqual(["received:done", "prepare:done", "label:done", "print:current", "scan:todo", "dropoff:todo"]);
  });
  it("keeps scan and carrier acceptance as independent events", () => {
    const scanned = sellerShippingStages({ payment_status: "paid", dropoff_scanned_at: "2026-12-25T00:00:00Z" });
    expect(scanned.find(s => s.key === "scan")?.state).toBe("done");
    expect(scanned.find(s => s.key === "dropoff")?.state).not.toBe("done");
    expect(scanned.find(s => s.key === "print")?.state).not.toBe("done");
    const accepted = sellerShippingStages({ payment_status: "paid", first_scan_at: "2026-12-25T00:00:00Z" });
    expect(accepted.find(s => s.key === "dropoff")?.state).toBe("done");
    expect(accepted.find(s => s.key === "scan")?.state).not.toBe("done");
  });
  it("envelope mailing never invents printing, scanning or carrier delivery", () => {
    const steps = sellerShippingStages({ payment_status: "paid", envelope_mailed_at: "2026-12-25T00:00:00Z" });
    expect(steps.find(s => s.key === "dropoff")?.state).toBe("done");
    for (const key of ["prepare", "label", "print", "scan"]) expect(steps.find(s => s.key === key)?.state).not.toBe("done");
  });
  it("a delivered status does not complete missing preparation events", () => {
    const steps = sellerShippingStages({ payment_status: "paid", status: "delivered", carrier_delivered_at: "2026-12-26T00:00:00Z" });
    expect(steps.filter(s => s.state === "done").map(s => s.key)).toEqual(["received"]);
  });
  it("shows nothing for an unpaid, cancelled or refunded order", () => {
    expect(sellerShippingStages({ payment_status: "pending" })).toEqual([]);
    expect(sellerShippingStages({ payment_status: "paid", status: "refunded" })).toEqual([]);
  });
});

describe("seller shipping actions follow the order, not the list tab", () => {
  const paid = { payment_status: "paid", status: "pending" };
  it("keeps item checking separate from package scanning and never blocks label generation", () => {
    const checked = { ...paid, shipment_verified_at: "2026-12-26" };
    expect(sellerLabelAccessProblem(checked)).toBeNull();
    expect(sellerShippingActions(checked)).toMatchObject({ canPrepare: true, canGenerate: true });
    expect(sellerShippingActions({ ...checked, label_url: "label.pdf" })).toMatchObject({ labelReady: true, canScan: true });
    expect(sellerShippingStages(checked).find(s => s.key === "scan")?.state).not.toBe("done");
  });
  it("locks envelope labels after mailing, shipment and delivery without another purchase", () => {
    for (const status of ["pending", "shipped", "delivered"]) {
      const actions = sellerShippingActions({ ...paid, status, envelope_mailed_at: "2026-12-26" }, { postagePrinted: true });
      expect(actions.labelReady).toBe(false);
      expect(actions.canGenerate).toBe(false);
      expect(actions.canMail).toBe(false);
    }
  });
  it("offers a package scan after envelope or tracked postage is generated", () => {
    expect(sellerShippingActions(paid, { postagePrinted: true })).toMatchObject({ canScan: true, canMail: true, canGenerate: false });
    expect(sellerShippingActions({ ...paid, label_url: "label.pdf", tracking_number: "9400" })).toMatchObject({ canScan: true, labelReady: true, canGenerate: false });
  });
  it("locks tracked labels after delivery and offers no further preparation", () => {
    expect(sellerShippingActions({ ...paid, status: "delivered", label_url: "label.pdf" })).toMatchObject({ labelReady: false, canPrepare: false, canScan: false, canGenerate: false });
  });
  it("stops offering Scan Package once the package is scanned", () => {
    expect(sellerShippingActions({ ...paid, label_url: "label.pdf", prep_status: "ready_for_dropoff" }).canScan).toBe(false);
    expect(sellerShippingActions({ ...paid, label_url: "label.pdf", dropoff_scanned_at: "2026-12-26" }).canScan).toBe(false);
  });
  it("never prepares unpaid, cancelled, refunded or pickup orders, or scans before postage exists", () => {
    for (const o of [{ payment_status: "pending" }, { ...paid, status: "cancelled" }, { ...paid, payment_status: "refunded" }]) {
      expect(sellerShippingActions(o)).toMatchObject({ canPrepare: false, canGenerate: false, canScan: false });
    }
    expect(sellerShippingActions(paid, { pickup: true })).toMatchObject({ labelReady: false, canPrepare: false, canScan: false });
    expect(sellerShippingActions(paid)).toMatchObject({ canGenerate: true, canScan: false });
  });
  it("locks ordinary labels immediately after package verification", () => {
    for (const proof of [{ dropoff_scanned_at: "2026-12-26" }, { prep_status: "ready_for_dropoff" }]) {
      expect(sellerLabelAccessProblem({ ...paid, ...proof })).toContain("authorized label reprint");
      expect(sellerShippingActions({ ...paid, label_url: "label.pdf", ...proof })).toMatchObject({ labelReady: false, canGenerate: false, canScan: false });
    }
  });
});

describe("delivery address lock", () => {
  const order = { buyer_id: "b", payment_status: "paid", status: "pending", tracking_number: null, label_transaction_id: null, ship_state: "NY", ship_country: "US" };
  it("lets the buyer correct the address before a label exists", () => {
    expect(addressCorrectionProblem(order, "b", "NY", "US")).toBeNull();
    expect(deliveryAddressLocked({ payment_status: "paid" })).toBe(false);
  });
  it("locks the address once a label is generated or its purchase has started, envelopes included", () => {
    const locked = ADDRESS_CORRECTION_MESSAGES.locked;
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

import { labelRefundable } from './shippingProtection';
describe('postage refund request protection', () => {
  it.each(['QUEUED','PENDING','SUCCESS'])('cannot repeat a %s tracked refund', label_refund_status => {
    expect(labelRefundable({label_transaction_id:'shp_x',shipping_status:'label_created',label_refund_status})).toBe(false);
  });
});
