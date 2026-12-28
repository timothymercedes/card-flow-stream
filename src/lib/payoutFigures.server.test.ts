import { describe, expect, it } from "vitest";
import { readPayoutAmountTotal } from "./payoutFigures.server";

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