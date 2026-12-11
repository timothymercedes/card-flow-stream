import { describe, expect, it } from "vitest";
import { entryBalanced, entryStatus, realEntries, reserveCsvRows, reserveIndicators, reserveProof, reserveSeries, searchEntries, sectionEntries, withdrawalProblem } from "./shippingReserve";
import { fixtureEntries as entries, fixturePosition as position } from "./shippingReserve.fixture";

describe("Shipping Reserve accounting", () => {
  const k = reserveIndicators(entries, position);

  it("counts collections, label costs and surplus once, from real labels only", () => {
    expect(realEntries(entries)).toHaveLength(7);
    expect(k.collectedCents).toBe(800 * 3 + 80 * 4);
    expect(k.expensesCents).toBe(500 * 3 + 200 * 3 + 300);
    expect(k.surplusCents).toBe(600); // the unshipped $3.00 is not surplus yet
    expect(k.platformExpenseCents).toBe(100);
  });

  it("keeps ordinary surplus as PullBid Live revenue: nothing is marked as owed to buyers", () => {
    expect(reserveCsvRows(entries)[0]).toMatchObject({ surplus_cents: 300, returned_to_seller_cents: 0 });
    expect(Object.keys(reserveCsvRows(entries)[0] ?? {})).not.toContain("buyer_refund_cents");
  });

  it("never counts a seller recovery as surplus: it only repays the label", () => {
    expect(k.recoveredCents).toBe(240);
    const recovered = entries.filter((e) => e.recoveredCents > 0);
    expect(recovered.every((e) => e.earnedCents <= 0)).toBe(true);
    expect(k.surplusCents + k.recoveredCents).toBeGreaterThan(k.surplusCents); // shown side by side, never added together
    expect(k.balanceCents).toBe(position.earnedCents); // balance = recorded earnings, recoveries are not in it
  });

  it("separates what is owed, disputed, held and pending from actual funds", () => {
    expect(k.outstandingSellerCents).toBe(120); // one confirmed share not yet recovered
    expect(k.disputedCents).toBe(120);
    expect(k.heldCents).toBe(100); // the seller's money during the dispute time
    expect(k.pendingCents).toBe(300 + 120 + 300); // waiting to ship + under review + surplus on hold
    expect(k.availableCents).toBe(0); // on-hold surplus and label money still out are not withdrawable
  });

  it("reports corrections and carrier adjustments apart", () => {
    expect(k.correctionsCents).toBe(30);
    expect(k.carrierAdjustmentsCents).toBe(100);
  });

  it("proves every line: cash = earned - label money still out + not yet recognised", () => {
    expect(entries.every(entryBalanced)).toBe(true);
    const proof = reserveProof(entries, position);
    expect(proof.cashCents).toBe(proof.earnedCents - proof.outstandingCents + proof.unrecognisedCents);
    expect(proof.earnedCents).toBe(position.earnedCents);
    expect(proof.balanced).toBe(true);
  });

  it("flags a double-counted line and a ledger that disagrees with the rules", () => {
    const doubled = entries.map((e, i) => (i === 0 ? { ...e, earnedCents: e.earnedCents * 2 } : e));
    expect(reserveProof(doubled, position).unbalanced).toHaveLength(1);
    expect(reserveProof(entries, { ...position, earnedCents: position.earnedCents + 300 })).toMatchObject({ ledgerDriftCents: 300, balanced: false });
  });

  it("names each line's state", () => {
    expect(entries.map(entryStatus)).toEqual(["Reconciled", "Waiting to ship", "On hold", "Test label", "Owed by seller (held)", "Reconciled", "Disputed", "Reconciled"]);
  });

  it("files lines under their section and finds them by order or seller", () => {
    expect(sectionEntries("surplus", entries)).toHaveLength(3);
    expect(sectionEntries("shortfalls", entries)).toHaveLength(5);
    expect(sectionEntries("corrections", entries)).toHaveLength(1);
    expect(sectionEntries("reconciliation", entries).map(entryStatus)).not.toContain("Reconciled");
    expect(searchEntries(entries, "mintvault")).toHaveLength(1);
    expect(searchEntries(entries, "pb-1044")).toHaveLength(1);
    expect(searchEntries(entries, "  ")).toHaveLength(entries.length);
  });

  it("builds chart points per day, week or month without test labels", () => {
    const days = reserveSeries(entries, "day");
    expect(days.map((d) => d.key)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-08"]);
    expect(reserveSeries(entries, "month")).toEqual([expect.objectContaining({ key: "2026-12", collected: 27.2, expenses: 24, surplus: 6, recovered: 2.4, outstanding: 1.2, disputed: 1.2 })]);
    expect(reserveSeries(entries, "week").map((d) => d.key)).toEqual(["2026-11-30", "2026-12-07"]);
  });

  it("refuses a withdrawal while switched off, above the available amount, or without an amount", () => {
    expect(withdrawalProblem(100, position)).toMatch(/switched off/);
    const open = { ...position, withdrawalsEnabled: true, availableCents: 300 };
    expect(withdrawalProblem(301, open)).toMatch(/\$3\.00 is reconciled and available/);
    expect(withdrawalProblem(0, open)).toMatch(/Enter an amount/);
    expect(withdrawalProblem(300, open)).toBeNull();
  });
});
