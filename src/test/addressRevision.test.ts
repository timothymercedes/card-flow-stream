import { describe, expect, it } from "vitest";
import { addressMovedSinceQuote, claimRevision, orderQuoteReference, quoteReferenceFor } from "@/lib/addressRevision";
import { readAddressRevision, readAddressRevisions } from "@/lib/addressRevision.server";

const ORDER = "11111111-2222-4333-8444-555555555555", OTHER = "99999999-2222-4333-8444-555555555555";

describe("a label quote is tied to the delivery address it was priced for", () => {
  it("the quote names its order and the address counter; older quotes without a counter still belong to their order", () => {
    expect(orderQuoteReference(ORDER, 3)).toBe(`order:${ORDER}:r3`);
    expect(orderQuoteReference(ORDER, null)).toBe(`order:${ORDER}`);
    expect(quoteReferenceFor(`order:${ORDER}:r3`, ORDER)).toEqual({ ok: true, revision: 3 });
    expect(quoteReferenceFor(`order:${ORDER}`, ORDER)).toEqual({ ok: true, revision: null });
    expect(quoteReferenceFor(`order:${ORDER}:r0`, ORDER)).toEqual({ ok: true, revision: 0 });
  });
  it("a quote for another order, or a tampered reference, is never accepted", () => {
    for (const ref of [`order:${OTHER}:r3`, `order:${OTHER}`, `order:${ORDER}:r`, `order:${ORDER}:r-1`, `order:${ORDER}:r3x`, `xorder:${ORDER}:r3`, "estimate", "", null, undefined])
      expect(quoteReferenceFor(ref, ORDER).ok).toBe(false);
  });
  it("the claim uses the quote's own counter, else the one read before the order; a known difference is a moved address", () => {
    expect(claimRevision(2, 5)).toBe(2);
    expect(claimRevision(null, 5)).toBe(5);
    expect(claimRevision(null, null)).toBeNull();
    expect(claimRevision(0, 4)).toBe(0);
    expect(addressMovedSinceQuote(2, 3)).toBe(true);
    expect(addressMovedSinceQuote(3, 3)).toBe(false);
    expect(addressMovedSinceQuote(null, 3)).toBe(false);
    expect(addressMovedSinceQuote(3, null)).toBe(false);
  });
});

describe("reading the counter never breaks postage when the database does not carry it yet", () => {
  const db = (answer: unknown) => ({ from: () => ({ select: () => ({ in: async () => answer }) }) });
  it("reads counters by order", async () => {
    const m = await readAddressRevisions(db({ data: [{ id: ORDER, ship_address_revision: 4 }, { id: OTHER, ship_address_revision: 0 }], error: null }), [ORDER, OTHER]);
    expect([m?.get(ORDER), m?.get(OTHER)]).toEqual([4, 0]);
    expect(await readAddressRevision(db({ data: [{ id: ORDER, ship_address_revision: 4 }], error: null }), ORDER)).toBe(4);
  });
  it("a missing column, a failed read, a thrown error or a value that is not a counter all answer null (earlier checks stay in force)", async () => {
    expect(await readAddressRevisions(db({ data: null, error: { code: "42703", message: "column orders.ship_address_revision does not exist" } }), [ORDER])).toBeNull();
    expect(await readAddressRevisions(db({ data: [{ id: ORDER }], error: null }), [ORDER])).toBeNull();
    expect(await readAddressRevisions(db({ data: [{ id: ORDER, ship_address_revision: -1 }], error: null }), [ORDER])).toBeNull();
    expect(await readAddressRevisions({ from: () => { throw new Error("down"); } }, [ORDER])).toBeNull();
    expect(await readAddressRevision(db({ data: [], error: null }), ORDER)).toBeNull();
  });
});
