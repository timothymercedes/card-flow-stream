import { describe, expect, it } from "vitest";
import { STAFF_ACCESS_MINUTES, accessMinutesLeft, reasonLooksMeaningful } from "@/lib/staffAccess";
import { accessAuditCsv, accessDurationSeconds, accessIsOpen, accessStatusText, filterAccessRows, type AccessAuditRow } from "@/lib/accessAudit";
import { PRODUCTION_TEST_DEFAULTS, REAL_PAYMENT_WARNING, centsFromDollars, productionLimitsProblem, productionTestRefusal } from "@/lib/productionTesting";
import { stripOverflow, stripStep } from "@/lib/scrollStrip";
import { sellerProgressText, sellerRequirementLabels } from "@/lib/sellerRequirements";
import { OWN_SALE_REFUSAL, isOwnSale } from "@/lib/staffConflict";

const T0 = Date.parse("2026-12-16T12:00:00Z");
const row = (o: Partial<AccessAuditRow>): AccessAuditRow => ({
  id: "s1", source: "session", staffId: "staff-1", staffUsername: "helper", staffRole: "admin", category: "private_profile",
  targetUserId: "m1", targetUsername: "member", record: "Profile @member", reason: "Report 4411 says this profile shows a scam link", at: "2026-12-16T12:00:00.000Z",
  outcome: "granted", denyReason: null, lastActivityAt: "2026-12-16T12:00:00.000Z", endedAt: null, endReason: null, ...o,
});

describe("restricted staff access", () => {
  it("lasts 30 minutes from the last activity, then is closed", () => {
    expect(STAFF_ACCESS_MINUTES).toBe(30);
    expect(accessIsOpen(row({}), T0 + 29 * 60_000)).toBe(true);
    expect(accessIsOpen(row({}), T0 + 30 * 60_000)).toBe(false);
    expect(accessMinutesLeft("2026-12-16T12:30:00Z", T0 + 29.5 * 60_000)).toBe(1);
    expect(accessMinutesLeft("2026-12-16T12:30:00Z", T0 + 31 * 60_000)).toBe(0);
  });
  it("is closed at once by sign-out, role removal or a manual lock", () => {
    for (const endReason of ["signed_out", "role_removed", "manual"]) expect(accessIsOpen(row({ endedAt: "2026-12-16T12:05:00.000Z", endReason }), T0 + 6 * 60_000)).toBe(false);
    expect(accessStatusText(row({ endedAt: "2026-12-16T12:05:00.000Z", endReason: "role_removed" }), T0 + 6 * 60_000)).toBe("Granted — ended (role removed)");
    expect(accessDurationSeconds(row({ endedAt: "2026-12-16T12:05:00.000Z", endReason: "manual" }), T0 + 60 * 60_000)).toBe(300);
  });
  it("needs a real reason, not filler", () => {
    expect(reasonLooksMeaningful("Report 4411 scam link check")).toBe(true);
    expect(reasonLooksMeaningful("short")).toBe(false);
    expect(reasonLooksMeaningful("aaaaaaaaaaaaaaaa")).toBe(false);
    expect(reasonLooksMeaningful("1234567890123")).toBe(false);
  });
  it("a refused attempt is never open and has no duration", () => {
    const denied = row({ id: "s2", outcome: "denied", denyReason: "reason_too_short", lastActivityAt: null });
    expect(accessIsOpen(denied, T0)).toBe(false);
    expect(accessStatusText(denied, T0)).toBe("Denied");
    expect(accessDurationSeconds(denied, T0)).toBeNull();
  });
  it("filters granted, denied and open-now records and searches by staff or member", () => {
    const rows = [row({}), row({ id: "s2", outcome: "denied", denyReason: "x", lastActivityAt: null, at: "2026-12-16T11:00:00.000Z", staffUsername: "other" })];
    expect(filterAccessRows(rows, { status: "denied" }, T0).map((r) => r.id)).toEqual(["s2"]);
    expect(filterAccessRows(rows, { status: "open" }, T0 + 60_000).map((r) => r.id)).toEqual(["s1"]);
    expect(filterAccessRows(rows, { q: "@helper" }, T0).map((r) => r.id)).toEqual(["s1"]);
    expect(filterAccessRows(rows, {}, T0).map((r) => r.id)).toEqual(["s1", "s2"]);
  });
  it("exports a reason that looks like a formula as plain text", () => {
    const csv = accessAuditCsv([row({ reason: '=HYPERLINK("http://x")' })], T0);
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
  });
});

describe("restricted production testing", () => {
  it("starts with the Owner's limits: $25 merchandise, $50 checkout, $100 a day, $300 overall", () => {
    expect(PRODUCTION_TEST_DEFAULTS).toEqual({ max_merch_cents: 2500, max_total_cents: 5000, daily_tester_cents: 10000, overall_budget_cents: 30000 });
    expect(productionLimitsProblem(PRODUCTION_TEST_DEFAULTS)).toBeNull();
  });
  it("refuses limits that contradict each other", () => {
    expect(productionLimitsProblem({ ...PRODUCTION_TEST_DEFAULTS, max_total_cents: 2000 })).toBe("Total per checkout cannot be lower than merchandise per transaction.");
    expect(productionLimitsProblem({ ...PRODUCTION_TEST_DEFAULTS, daily_tester_cents: 4000 })).toBe("The daily limit cannot be lower than the total per checkout.");
    expect(productionLimitsProblem({ ...PRODUCTION_TEST_DEFAULTS, overall_budget_cents: 9000 })).toBe("The overall budget cannot be lower than the daily limit.");
  });
  it("every refusal says nothing was charged", () => {
    for (const reason of ["disabled", "same_account", "not_authorized", "orders", "merchandise_limit", "checkout_limit", "daily_limit", "overall_budget", "anything_else"]) {
      expect(productionTestRefusal(reason, 2500, 100)).toMatch(/No charge was made\.$/);
    }
    expect(productionTestRefusal("merchandise_limit", 2500)).toBe("Production test merchandise is limited to $25.00 per transaction. No charge was made.");
    expect(productionTestRefusal("same_account")).toBe("A tester cannot buy from their own account. No charge was made.");
  });
  it("reads typed dollar amounts exactly and warns in the required words", () => {
    expect(centsFromDollars("$25")).toBe(2500);
    expect(centsFromDollars("19.99")).toBe(1999);
    expect(centsFromDollars("25.999")).toBeNull();
    expect(centsFromDollars("-5")).toBeNull();
    expect(REAL_PAYMENT_WARNING).toBe("REAL PAYMENT — ACTUAL MONEY WILL BE CHARGED.");
  });
});

describe("staff who also sell", () => {
  it("never decide the payout of their own sale", () => {
    expect(isOwnSale("u1", "u1")).toBe(true);
    expect(isOwnSale("u1", "u2")).toBe(false);
    expect(isOwnSale("u1", null)).toBe(false);
    expect(OWN_SALE_REFUSAL).toBe("This is your own sale, so another authorized person must decide its payout.");
  });
  it("see what Stripe still needs in plain words, never raw codes", () => {
    expect(sellerRequirementLabels(["external_account", "individual.verification.document", "individual.dob.day", "individual.dob.month", "weird.new_code"]))
      .toEqual(["A bank account for payouts", "A photo of your ID document", "Your date of birth", "Other information Stripe asks for"]);
    expect(sellerProgressText({ details_submitted: false })).toBe("Not finished: the Stripe form has not been submitted yet.");
    expect(sellerProgressText({ details_submitted: true, outstanding: ["A bank account for payouts"] })).toBe("Stripe needs more information before it can finish.");
    expect(sellerProgressText({ details_submitted: true, charges_enabled: true, payouts_enabled: false })).toBe("Submitted: Stripe is reviewing your information.");
    expect(sellerProgressText({ details_submitted: true, charges_enabled: true, payouts_enabled: true, environment: "live" })).toBe("Complete: Stripe has enabled payments and payouts.");
  });
});

describe("sideways menus", () => {
  it("show an arrow only on the side that hides entries", () => {
    expect(stripOverflow(0, 300, 300)).toEqual({ left: false, right: false });
    expect(stripOverflow(0, 300, 900)).toEqual({ left: false, right: true });
    expect(stripOverflow(300, 300, 900)).toEqual({ left: true, right: true });
    expect(stripOverflow(600, 300, 900)).toEqual({ left: true, right: false });
    expect(stripStep(400)).toBe(300);
    expect(stripStep(100)).toBe(120);
  });
});
