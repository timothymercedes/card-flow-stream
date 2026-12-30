import { describe, expect, it } from "vitest";
import { countedLockCents, readCountedLockCents, readPayoutAmountTotal } from "./payoutFigures.server";

describe("complete withdrawal restriction totals", () => {
  it("counts every hold, even when the service returns fewer rows than requested", async () => {
    const rows = [{ amount: 3134 }, { amount: 2375 }, { amount: 1 }];
    const offsets: number[] = [];
    const total = await readPayoutAmountTotal(async from => { offsets.push(from); return { data: rows.slice(from, from + 1), error: null, count: 3 }; }, "amount");
    expect(total).toBe(5510);
    expect(offsets).toEqual([0, 1, 2]);
  });
  it("does not disguise a failed read as zero or a partial balance", async () => {
    await expect(readPayoutAmountTotal(async from => from ? { data: null, error: new Error("offline") } : { data: [{ amount: 10 }], error: null }, "amount")).rejects.toThrow("could not be read");
  });
  it("handles a genuinely empty result and refuses invalid financial values", async () => {
    expect(await readPayoutAmountTotal(async () => ({ data: [], error: null }), "amount")).toBe(0);
    for (const amount of [-1, 1.5, "unknown", Infinity]) await expect(readPayoutAmountTotal(async () => ({ data: [{ amount }], error: null }), "amount")).rejects.toThrow("needs review");
  });
});

describe("a refund lock is never subtracted twice", () => {
  const lock = (order_id: string, amount_cents: number) => ({ order_id, amount_cents });
  it("a lock on a fully refunded order takes nothing from the seller's other sales", () => {
    // $3.74 from two delivered sales; a $31.34 lock left on an order refunded months earlier.
    const locked = countedLockCents([lock("refunded", 3134)], [{ id: "refunded", payment_status: "refunded", refunded_amount: 33.98 }]);
    expect(locked).toBe(0);
    expect(Math.max(0, 374 - locked)).toBe(374);
  });
  it("a lock on an order that no longer exists, was charged back or partly refunded holds nothing counted", () => {
    expect(countedLockCents([lock("gone", 2375)], [])).toBe(0);
    expect(countedLockCents([lock("cb", 500)], [{ id: "cb", payment_status: "chargeback", refunded_amount: null }])).toBe(0);
    expect(countedLockCents([lock("part", 500)], [{ id: "part", payment_status: "paid", refunded_amount: 2 }])).toBe(0);
  });
  it("a lock on a paid, unrefunded order still holds its full amount", () => {
    expect(countedLockCents([lock("open", 1200), lock("refunded", 3134)], [{ id: "open", payment_status: "paid", refunded_amount: 0 }, { id: "refunded", payment_status: "refunded", refunded_amount: 33.98 }])).toBe(1200);
  });
  it("refuses an invalid amount and never treats a failed read as nothing locked", async () => {
    expect(() => countedLockCents([lock("open", -1)], [])).toThrow("needs review");
    await expect(readCountedLockCents(async () => ({ data: null, error: new Error("offline") }), async () => ({ data: [], error: null }))).rejects.toThrow("could not be read");
    await expect(readCountedLockCents(async () => ({ data: [lock("open", 100)], error: null, count: 1 }), async () => ({ data: null, error: new Error("offline") }))).rejects.toThrow("could not be read");
  });
  it("reads every page of locks", async () => {
    const all = [lock("a", 100), lock("b", 200), lock("c", 300)];
    const total = await readCountedLockCents(async (from) => ({ data: all.slice(from, from + 1), error: null, count: 3 }),
      async (ids) => ({ data: ids.filter((i) => i !== "b").map((id) => ({ id, payment_status: "paid", refunded_amount: 0 })), error: null }));
    expect(total).toBe(400);
  });
});
