// Step 1 of Jan 2 2027: postage figures stay out of member order reads, a hand-typed tracking number always gets a
// carrier (chosen or named by the number, never guessed), and the shipping steps tick only on their own record.
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { ORDER_BUYER_COLUMNS, ORDER_MEMBER_COLUMNS, ORDER_SELLER_PRIVATE_FIELDS, ORDER_SERVER_ONLY_FIELDS } from "@/lib/orderAddresses";
import { CARRIER_NEEDED_MESSAGE, resolveManualCarrier, validatedCarrierFromTracking } from "@/lib/carrierTracking";
import { registerSellerOrderTracking } from "@/lib/orderTracking.server";
import { OWN_LABEL_NOTE, OWN_LABEL_SHIPPED_NOTE, deliveryAddressLocked, hasPurchasedLabel, hasShippingLabel, sellerShippingStages } from "@/lib/shippingStages";

describe("1. label cost and shipping margin are not member figures", () => {
  it("no member screen lists them, and they are marked server-only", () => {
    const cols = ORDER_MEMBER_COLUMNS.split(",");
    expect(cols).not.toContain("label_cost_cents");
    expect(cols).not.toContain("shipping_margin_cents");
    expect(ORDER_SERVER_ONLY_FIELDS).toEqual(expect.arrayContaining(["label_cost_cents", "shipping_margin_cents"]));
    for (const keep of ["shipping_amount", "tax_cents", "final_charged_total_cents", "refunded_amount", "tracking_number", "carrier"]) expect(cols).toContain(keep);
  });
  it("the prepared database change closes those two columns, keeps them closed through the Owner's address switch, and its undo restores today's steps", () => {
    const read = (f: string) => readFileSync(`release-candidates/order-postage-privacy/${f}`, "utf8");
    const schema = read("schema.sql");
    expect(schema).toContain("REVOKE SELECT (label_cost_cents, shipping_margin_cents) ON public.orders FROM authenticated;");
    // Switching the protection on grants exactly the columns member screens list: one missing refuses whole order reads.
    const granted = /order_address_lock_apply[\s\S]*?GRANT SELECT \(([^)]*)\) ON public\.orders TO authenticated/.exec(schema)?.[1]?.split(",").map((c) => c.trim()).sort();
    expect(granted).toEqual(ORDER_MEMBER_COLUMNS.split(",").sort());
    expect(/order_address_lock_release[\s\S]*NOT IN \('label_cost_cents', 'shipping_margin_cents'\)/.test(schema)).toBe(true);
    expect(schema).not.toMatch(/GRANT SELECT ON public\.orders TO authenticated/);
    expect(read("rollback.sql")).toContain("GRANT SELECT (label_cost_cents, shipping_margin_cents) ON public.orders TO authenticated;");
    const out = read("rehearsal-output.txt");
    expect(out).toMatch(/ALL \d+ CHECKS PASSED/);
    expect(out).not.toContain("FAIL ");
  });
});

// A USPS number built with the carrier's own check digit rule, so the test does not rest on a real parcel.
const usps = (body21: string) => { let sum = 0; for (let i = body21.length - 1, w = 3; i >= 0; i--, w = 4 - w) sum += Number(body21[i]) * w; return body21 + String((10 - (sum % 10)) % 10); };
const USPS = usps("940011189922381742691");
const UPS = "1Z999AA10123456784";

describe("2. Mark as Shipped always saves a carrier", () => {
  it("recognises only numbers that name their own carrier", () => {
    expect(validatedCarrierFromTracking(UPS)).toBe("ups");
    expect(validatedCarrierFromTracking("1z 999 aa1 01 2345 6784")).toBe("ups");
    expect(validatedCarrierFromTracking(USPS)).toBe("usps");
    expect(validatedCarrierFromTracking("42014202" + USPS)).toBe("usps");
    expect(validatedCarrierFromTracking("EA123456785US")).toBe("usps");
  });
  it("does not guess: wrong check digits and all-digit numbers several carriers use name nobody", () => {
    expect(validatedCarrierFromTracking("1Z999AA10123456785")).toBeNull();
    expect(validatedCarrierFromTracking(USPS.slice(0, -1) + String((Number(USPS.slice(-1)) + 1) % 10))).toBeNull();
    for (const n of ["123456789012", "123456789012345", "1234567890", "", "XX12345678", null]) expect(validatedCarrierFromTracking(n)).toBeNull();
  });
  it("Carrier: detect saves the recognised carrier, and asks the seller to choose when it cannot tell", () => {
    expect(resolveManualCarrier(UPS, "")).toEqual({ ok: true, carrier: "UPS", source: "tracking_number_format" });
    expect(resolveManualCarrier(USPS, undefined)).toEqual({ ok: true, carrier: "USPS", source: "tracking_number_format" });
    expect(resolveManualCarrier("123456789012", "")).toEqual({ ok: false, message: CARRIER_NEEDED_MESSAGE });
  });
  it("the seller's own choice is saved as chosen, and only a listed carrier is accepted", () => {
    expect(resolveManualCarrier("123456789012", "FedEx")).toEqual({ ok: true, carrier: "FedEx", source: "seller_selected" });
    expect(resolveManualCarrier(UPS, "Other")).toEqual({ ok: true, carrier: "Other", source: "seller_selected" });
    expect(resolveManualCarrier(UPS, "Made Up Express")).toMatchObject({ ok: false });
  });

  const SELLER = "11111111-1111-4111-8111-111111111111"; const ORDER = "22222222-2222-4222-8222-222222222222";
  const deps = (order: unknown, saved = true) => ({ readOrder: vi.fn(async () => order as never), register: vi.fn(async () => true), logEvent: vi.fn(async () => {}), saveCarrier: vi.fn(async () => saved) });
  it("the server fills in a missing carrier only when the number names it, and records where it came from", async () => {
    const d = deps({ id: ORDER, seller_id: SELLER, tracking_number: UPS, carrier: null });
    await expect(registerSellerOrderTracking(d, SELLER, ORDER)).resolves.toEqual({ status: "registered" });
    expect(d.saveCarrier).toHaveBeenCalledWith(ORDER, "UPS", UPS);
    expect(d.logEvent).toHaveBeenCalledWith(ORDER, expect.any(String), expect.objectContaining({ tracking_source: "seller_entered", carrier_source: "tracking_number_format", carrier: "ups" }));
  });
  it("an order saved with no carrier and an unclear number is reported as needing the seller's choice; nothing is registered or invented", async () => {
    const d = deps({ id: ORDER, seller_id: SELLER, tracking_number: "ZZ00", carrier: null });
    await expect(registerSellerOrderTracking(d, SELLER, ORDER)).resolves.toEqual({ status: "carrier_needed" });
    expect(d.saveCarrier).not.toHaveBeenCalled();
    expect(d.register).not.toHaveBeenCalled();
  });
  it("a carrier the seller chose is never overwritten, and another member is refused", async () => {
    const d = deps({ id: ORDER, seller_id: SELLER, tracking_number: UPS, carrier: "FedEx" });
    await registerSellerOrderTracking(d, SELLER, ORDER);
    expect(d.saveCarrier).not.toHaveBeenCalled();
    expect(d.logEvent).toHaveBeenCalledWith(ORDER, expect.any(String), expect.objectContaining({ carrier_source: "seller_selected" }));
    await expect(registerSellerOrderTracking(d, "33333333-3333-4333-8333-333333333333", ORDER)).rejects.toThrow("Order not found");
  });
});

describe("3. each shipping step rests on its own record", () => {
  const st = (o: Parameters<typeof sellerShippingStages>[0], ui = {}) => Object.fromEntries(sellerShippingStages(o, ui).map((s) => [s.key, s.state]));
  const paid = { payment_status: "paid" } as const;
  it("a hand-typed tracking number never ticks Generate Shipping Label or Print", () => {
    const own = { ...paid, status: "shipped", tracking_number: UPS, carrier: "UPS", shipped_at: "2027-01-02T00:00:00Z" };
    expect(hasPurchasedLabel(own)).toBe(false);
    expect(st(own)).toEqual({ received: "done", prepare: "unrecorded", label: "not_applicable", print: "not_applicable", scan: "unrecorded", dropoff: "current" });
    const steps = sellerShippingStages(own);
    expect(steps.find((s) => s.key === "label")?.note).toBe(OWN_LABEL_NOTE);
    expect(steps.find((s) => s.key === "dropoff")?.note).toBe(OWN_LABEL_SHIPPED_NOTE);
    // The same after a reload with the carrier's own scan: acceptance is ticked, the label still is not.
    expect(st({ ...own, first_scan_at: "2027-01-03T00:00:00Z" })).toMatchObject({ label: "not_applicable", print: "not_applicable", dropoff: "done" });
  });
  it("a label bought here ticks the label step from its purchase record, and printing only from the opened-file record", () => {
    const bought = { ...paid, tracking_number: USPS, label_transaction_id: "shp_1", label_purchased_at: "2027-01-02T00:00:00Z" };
    expect(st(bought)).toMatchObject({ label: "done", print: "current", scan: "todo", dropoff: "todo" });
    expect(st(bought, { labelOpened: true })).toMatchObject({ label: "done", print: "done", scan: "current" });
    expect(sellerShippingStages(bought).some((s) => s.note)).toBe(false);
  });
  it("envelope postage printed here is its own case, not a tracked label and not an own label", () => {
    expect(st(paid, { postagePrinted: true })).toMatchObject({ label: "done", print: "current" });
    expect(st({ ...paid, envelope_mailed_at: "2027-01-02T00:00:00Z" }, { postagePrinted: true, labelOpened: true })).toMatchObject({ label: "done", print: "done", scan: "unrecorded", dropoff: "done" });
  });
  it("keeps the earlier locks: a typed tracking number still blocks a second label and an address change", () => {
    const own = { ...paid, tracking_number: UPS };
    expect(hasShippingLabel(own)).toBe(true);
    expect(deliveryAddressLocked(own)).toBe(true);
  });
});

describe("4. buyer order list on a phone", () => {
  const src = readFileSync("src/routes/orders.tsx", "utf8");
  it("shows attention only for payment, counteroffers and disputes, and nothing when all is clear", () => {
    expect(src).toContain('<MemberAttention only={["payment", "buyerOffers", "buyerDisputes"]} quietWhenClear');
  });
  it("keeps the policy notice, under the list on a phone", () => {
    expect(src.match(/<FinalSaleNotice variant="compact" context="receipt" \/>/g)?.length).toBe(2);
  });
});

describe("buyer order reads never list the seller's or the company's figures", () => {
  const buyer = ORDER_BUYER_COLUMNS.split(",");
  it("leaves out every seller-private field and keeps the buyer's own totals and tracking", () => {
    for (const f of ORDER_SELLER_PRIVATE_FIELDS) expect(buyer, f).not.toContain(f);
    for (const f of ["amount", "shipping_amount", "tax_cents", "refunded_amount", "final_charged_total_cents", "tracking_number", "tracking_url", "carrier", "payment_status"]) expect(buyer, f).toContain(f);
    expect(buyer.length).toBe(ORDER_MEMBER_COLUMNS.split(",").length - ORDER_SELLER_PRIVATE_FIELDS.length);
  });
  it("the buyer order list and the cart use the buyer list only", () => {
    for (const file of ["src/routes/orders.tsx", "src/routes/cart.tsx"]) {
      const src = readFileSync(file, "utf8");
      expect(src, file).toContain("ORDER_BUYER_COLUMNS");
      expect(src, file).not.toContain("ORDER_MEMBER_COLUMNS");
      for (const f of ORDER_SELLER_PRIVATE_FIELDS) expect(src, `${file}: ${f}`).not.toMatch(new RegExp(`\\b${f}\\b`));
    }
  });
  it("the prepared closing stage names exactly these fields and grants exactly the buyer list", () => {
    const sql = readFileSync("release-candidates/order-postage-privacy/stage2c-close-seller-figures.sql", "utf8");
    const revoked = /REVOKE SELECT \(([^)]+)\) ON public\.orders FROM authenticated/.exec(sql)?.[1]?.split(", ").sort();
    expect(revoked).toEqual([...ORDER_SELLER_PRIVATE_FIELDS].sort());
    const granted = /GRANT SELECT \(([^)]+)\) ON public\.orders TO authenticated/.exec(sql)?.[1]?.split(", ").sort();
    expect(granted).toEqual([...buyer].sort());
    const fn = readFileSync("release-candidates/order-postage-privacy/stage2a-seller-figures-function.sql", "utf8");
    for (const f of ORDER_SELLER_PRIVATE_FIELDS) expect(fn, f).toContain(`'${f}', o.${f}`);
    expect(fn).toContain("o.seller_id = auth.uid()");
    expect(fn).not.toContain("buyer_id");
    expect(fn).toContain("FROM PUBLIC, anon");
  });
});
