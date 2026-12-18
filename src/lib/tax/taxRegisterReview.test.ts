import { describe, expect, it } from "vitest";
import { bulkChangeProblem, bulkPatch, nexusAlert, nexusAlertBody, reviewStripeRegistrations } from "./taxRegisterReview";

const row = (code: string, status = "unknown", stripeRegistrationId: string | null = null, registeredOn: string | null = null) => ({ code, status, stripeRegistrationId, registeredOn });

describe("tax register: Stripe registrations", () => {
  it("proposes only states Stripe is actively collecting in", () => {
    const r = reviewStripeRegistrations([row("NY"), row("CA"), row("TX")], [
      { state: "NY", status: "active", id: "taxreg_1", activeFrom: "2026-12-18", type: "state_sales_tax" },
      { state: "CA", status: "scheduled", id: "taxreg_2", activeFrom: "2027-01-01", type: "state_sales_tax" },
      { state: "TX", status: "expired", id: "taxreg_3", activeFrom: "2025-01-01", type: "state_sales_tax" },
    ]);
    expect(r.toRecord).toEqual([{ code: "NY", registeredOn: "2026-12-18", stripeRegistrationId: "taxreg_1" }]);
    expect(r.missingInStripe).toEqual([]);
  });
  it("leaves a matching state alone and keeps a date the Owner already recorded", () => {
    const regs = [{ state: "NY", status: "active", id: "taxreg_1", activeFrom: "2026-12-18", type: "state_sales_tax" }];
    expect(reviewStripeRegistrations([row("NY", "registered", "taxreg_1", "2026-12-01")], regs)).toEqual({ toRecord: [], missingInStripe: [], matched: ["NY"] });
    expect(reviewStripeRegistrations([row("NY", "registered", null, "2026-12-01")], regs).toRecord).toEqual([{ code: "NY", registeredOn: "2026-12-01", stripeRegistrationId: "taxreg_1" }]);
  });
  it("ignores registrations that are not state sales tax, whatever their order", () => {
    const r = reviewStripeRegistrations([row("CO"), row("IL")], [
      { state: "CO", status: "active", id: "taxreg_fee", activeFrom: "2026-01-01", type: "state_retail_delivery_fee" },
      { state: "IL", status: "active", id: "taxreg_lease", activeFrom: "2026-01-01", type: "local_lease_tax" },
      { state: "IL", status: "active", id: "taxreg_il", activeFrom: "2026-02-01", type: "state_sales_tax" },
    ]);
    expect(r.toRecord).toEqual([{ code: "IL", registeredOn: "2026-02-01", stripeRegistrationId: "taxreg_il" }]);
  });
  it("flags a state recorded as registered that Stripe is not collecting in", () => {
    expect(reviewStripeRegistrations([row("NJ", "registered", "x", "2026-01-01")], []).missingInStripe).toEqual(["NJ"]);
  });
  it("never treats a state without a Stripe registration as having no obligation", () => {
    const r = reviewStripeRegistrations([row("CA")], []);
    expect(r).toEqual({ toRecord: [], missingInStripe: [], matched: [] });
  });
});

describe("tax register: one change for many states", () => {
  it("needs a selection, a change and a written reason for a status", () => {
    expect(bulkChangeProblem({ warnAtPct: 80 }, 0)).toMatch(/Select/);
    expect(bulkChangeProblem({}, 3)).toMatch(/Choose/);
    expect(bulkChangeProblem({ status: "no_obligation", reason: "short" }, 3)).toMatch(/reason/);
    expect(bulkChangeProblem({ status: "no_obligation", reason: "Adviser confirmed no nexus, Dec 2026" }, 3)).toBeNull();
    expect(bulkChangeProblem({ nexusSalesCents: 10_000_000 }, 56)).toBeNull();
  });
  it("refuses to record registrations in bulk", () => {
    expect(bulkChangeProblem({ status: "registered", reason: "Registered everywhere" }, 5)).toMatch(/one state at a time/);
  });
  it("sends only the fields being changed", () => {
    expect(bulkPatch({ nexusSalesCents: 10_000_000, nexusTransactions: 200 })).toEqual({ nexus_sales_cents: 10_000_000, nexus_transactions: 200 });
    expect(bulkPatch({ status: "no_obligation", reason: "  Adviser confirmed  " })).toEqual({ status: "no_obligation", reason: "Adviser confirmed" });
  });
});

describe("tax register: threshold alerts", () => {
  const base = { status: "no_obligation", nexusSalesCents: 10_000_000, nexusTransactions: 200, warnAtPct: 80 };
  it("uses the higher of the sales and payment-count percentages", () => {
    expect(nexusAlert(base, 1_000_000, 170)).toEqual({ alert: "approaching", pct: 85 });
    expect(nexusAlert(base, 10_000_000, 1)).toEqual({ alert: "reached", pct: 100 });
    expect(nexusAlert(base, 7_900_000, 10)).toEqual({ alert: "none", pct: 79 });
  });
  it("says so when no threshold is recorded, and stays quiet for registered and no-sales-tax states", () => {
    expect(nexusAlert({ ...base, nexusSalesCents: null, nexusTransactions: null }, 99_999_999, 9999).alert).toBe("threshold_not_set");
    expect(nexusAlert({ ...base, status: "registered" }, 99_999_999, 9999).alert).toBe("none");
    expect(nexusAlert({ ...base, status: "unknown" }, 9_000_000, 0).alert).toBe("approaching");
  });
  it("words the Owner's notice", () => {
    expect(nexusAlertBody("Texas", "approaching", 85)).toContain("85%");
    expect(nexusAlertBody("Texas", "reached", 104)).toContain("reached");
  });
});
