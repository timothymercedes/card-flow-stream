import { describe, expect, it } from "vitest";
import { tradeParcel } from "./tradeParcel";

describe("trade package worked out from the items", () => {
  it("has nothing to ship when the trader gives no item", () => {
    expect(tradeParcel([])).toBeNull();
  });
  it("prices a single raw card without anything typed, in a tracked padded mailer (never an envelope)", () => {
    const p = tradeParcel([{ category: "Pokémon", name: "Jinbe" }])!;
    expect(p.packageKey).toBe("padded_mailer");
    expect(p.ready).toBe(true);
    expect(p.measure.weightOz).toBeGreaterThan(0);
  });
  it("adds weight for every card on the trader's side", () => {
    const one = tradeParcel([{ category: "Pokémon", name: "A" }])!.measure.weightOz!;
    const three = tradeParcel([{ category: "Pokémon", name: "A" }, { category: "Pokémon", name: "B" }, { category: "Pokémon", name: "C" }])!.measure.weightOz!;
    expect(three).toBeGreaterThan(one);
  });
  it("treats a graded card as a slab", () => {
    const raw = tradeParcel([{ category: "Pokémon", name: "A" }])!.measure.weightOz!;
    const slab = tradeParcel([{ category: "Pokémon", name: "A", isGraded: true, grader: "PSA" }])!;
    expect(slab.ready).toBe(true);
    expect(slab.measure.weightOz!).toBeGreaterThan(raw);
  });
  it("never guesses the weight of an item that is not a card", () => {
    const p = tradeParcel([{ category: "Electronics", name: "Dyson V15 vacuum" }])!;
    expect(p.ready).toBe(false);
    expect(p.measure.weightOz).toBeNull();
  });
  it("asks for the weight when a card travels with another kind of item", () => {
    const p = tradeParcel([{ category: "Pokémon", name: "A" }, { category: "Tools", name: "Drill" }])!;
    expect(p.ready).toBe(false);
    expect(p.measure.lengthIn).toBeGreaterThan(0);
  });
});
