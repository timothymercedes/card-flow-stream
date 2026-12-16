import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { privateShowTipAllowed, tipAmountProblem } from "./tipAmount";

describe("stream tip amounts", () => {
  it("accepts whole-cent tips from $2 to $500", () => {
    for (const cents of [200, 201, 500, 1234, 49999, 50000]) expect(tipAmountProblem(cents), String(cents)).toBeNull();
  });
  it("refuses any tip with a fraction of a cent", () => {
    for (const cents of [200.5, 250.01, 499.999, 49999.5]) expect(tipAmountProblem(cents), String(cents)).toBe("Tip amounts can't include fractions of a cent");
  });
  it("refuses tips under $2 and over $500", () => {
    for (const cents of [0, -500, 199, 199.99]) expect(tipAmountProblem(cents), String(cents)).toBe("Minimum tip is $2");
    for (const cents of [50001, 50000.5, 1e9]) expect(tipAmountProblem(cents), String(cents)).toBe("Maximum tip is $500");
  });
  it("refuses values that are not real numbers", () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, "500", null, undefined]) expect(tipAmountProblem(value)).not.toBeNull();
  });
  it("is the check the tip payment handler runs before any charge is prepared", () => {
    const source = readFileSync("src/lib/stripe-connect.functions.ts", "utf8");
    const start = source.indexOf("export const createStreamTipPaymentIntent");
    const validator = source.slice(start, source.indexOf(".handler(", start));
    expect(validator).toContain("tipAmountProblem(data.amountCents)");
  });
});

describe("tips on private shows", () => {
  it("allows only an admitted co-host", () => {
    expect(privateShowTipAllowed(false, false, false)).toBe(false);
    expect(privateShowTipAllowed(false, true, true)).toBe(false);
    expect(privateShowTipAllowed(true, false, false)).toBe(false);
    expect(privateShowTipAllowed(true, true, false)).toBe(true);
    expect(privateShowTipAllowed(true, false, true)).toBe(true);
  });
});
