import { describe, expect, it, vi } from "vitest";
import { createRequestBatch } from "@/lib/requestBatch";

describe("request batch", () => {
  it("sends posts asked for together in one call and gives each its own answer", async () => {
    const load = createRequestBatch<{ id: string }, string>({ key: i => i.id, wait: 5 });
    const send = vi.fn(async (items: { id: string }[]) => items.map(i => `answer-${i.id}`));
    const answers = await Promise.all([load("me", { id: "a" }, send), load("me", { id: "b" }, send), load("me", { id: "a" }, send)]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toEqual([{ id: "a" }, { id: "b" }]);
    expect(answers).toEqual(["answer-a", "answer-b", "answer-a"]);
  });
  it("never mixes two members into one call", async () => {
    const load = createRequestBatch<{ id: string }, string>({ key: i => i.id, wait: 5 });
    const one = vi.fn(async (items: { id: string }[]) => items.map(() => "one")), two = vi.fn(async (items: { id: string }[]) => items.map(() => "two"));
    expect(await Promise.all([load("u1", { id: "a" }, one), load("u2", { id: "a" }, two)])).toEqual(["one", "two"]);
    expect(one).toHaveBeenCalledTimes(1); expect(two).toHaveBeenCalledTimes(1);
  });
  it("splits a long list and fails only the callers of a failed call", async () => {
    const load = createRequestBatch<{ id: string }, string>({ key: i => i.id, wait: 5, max: 2 });
    const send = vi.fn(async (items: { id: string }[]) => { if (items.some(i => i.id === "c")) throw new Error("down"); return items.map(i => i.id); });
    const results = await Promise.allSettled(["a", "b", "c"].map(id => load("me", { id }, send)));
    expect(send).toHaveBeenCalledTimes(2);
    expect(results.map(r => r.status)).toEqual(["fulfilled", "fulfilled", "rejected"]);
  });
});
