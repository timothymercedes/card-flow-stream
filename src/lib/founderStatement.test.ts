import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildStatement, easternDay, easternTime, filterStatement, signedMoney, statementReason, statementReference, statementTotals, type CompanyLine } from "./founderStatement";

const line = (seq: number, kind: string, from: string | null, to: string | null, amountCents: number, reason: string, more: Partial<CompanyLine> = {}): CompanyLine =>
  ({ seq, kind, from, to, amountCents, reason, side: "seller", orderId: "o1", founderId: "f1", transferId: null, providerRef: null, at: "2026-12-16T02:15:00Z", hash: `h${seq}`, ...more });

const lines = [
  line(1, "company_contribution", null, "provisional", 10_000, "founder_ineligible"),
  line(2, "company_contribution", null, "provisional", 20_000, "over_cap", { orderId: "o2", founderId: "f2", at: "2026-12-16T01:32:00Z" }),
  line(3, "company_contribution", null, "provisional", 7_500, "referral_expired", { orderId: "o3", side: "buyer" }),
  line(4, "company_release", "provisional", "reconciled", 10_000, "hold period ended"),
  line(5, "company_reversal", "provisional", null, 5_000, "final commission reduced", { orderId: "o2", founderId: "f2" }),
  line(6, "owner_transfer", "reconciled", "transferred", 4_000, "Operating costs", { transferId: "t1" }),
];

describe("Founder Account statement", () => {
  it("names each contribution by the rule that sent it to the company account", () => {
    expect(buildStatement(lines).map((e) => e.reasonLabel)).toEqual(["Inactive Founder", "Commission Limit Exceeded", "Expired Buyer Referral", "Hold period ended", "Commission reduced or refunded", "Transfer to the operating account"]);
    expect(statementReason("company_contribution", "referral_expired", "seller")).toBe("referral_expired_seller");
  });
  it("credits, debits and keeps a running balance, with pending and available apart", () => {
    const s = buildStatement(lines);
    expect(s.map((e) => e.amountCents)).toEqual([10_000, 20_000, 7_500, 0, -5_000, -4_000]);
    expect(s.map((e) => e.balanceCents)).toEqual([10_000, 30_000, 37_500, 37_500, 32_500, 28_500]);
    expect(s[5]).toMatchObject({ pendingCents: 22_500, availableCents: 6_000, status: "Completed", type: "withdrawal" });
    expect(s[0]?.status).toBe("Available");
    expect(s[1]?.status).toBe("Pending");
  });
  it("orders by ledger sequence whatever order the rows arrive in, and gives each a unique reference", () => {
    const s = buildStatement([...lines].reverse());
    expect(s.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(new Set(s.map((e) => e.reference)).size).toBe(6);
    expect(statementReference(42)).toBe("PFA-00000042");
  });
  it("totals the account: balance, pending, available, this month and lifetime", () => {
    expect(statementTotals(buildStatement(lines), "2026-12-20T12:00:00Z")).toEqual({ balanceCents: 28_500, pendingCents: 22_500, availableCents: 6_000, monthContributedCents: 32_500, lifetimeContributedCents: 37_500, lifetimeReversedCents: 5_000, withdrawnCents: 4_000, entries: 6 });
    expect(statementTotals(buildStatement(lines), "2027-01-05T12:00:00Z").monthContributedCents).toBe(0);
    expect(statementTotals([])).toMatchObject({ balanceCents: 0, entries: 0 });
  });
  it("shows the exact date and time in Eastern Time", () => {
    expect(easternTime("2026-12-16T02:15:00Z")).toBe("December 15, 2026, 9:15 PM EST");
    expect(easternTime("2026-07-04T16:05:00Z")).toBe("July 4, 2026, 12:05 PM EDT");
    expect(easternDay("2026-12-16T02:15:00Z")).toBe("2026-12-15");
  });
  it("searches by Founder, username or reference and filters by date, Founder, reason and type", () => {
    const s = buildStatement(lines), words = (e: { founderId: string | null }) => (e.founderId === "f2" ? ["Jane Doe", "janed", "#2"] : ["John Doe", "johnd", "#1"]);
    const all = { q: "", reason: "", type: "", from: null, to: null, founderId: null };
    expect(filterStatement(s, { ...all, q: "jane" }, words).map((e) => e.seq)).toEqual([2, 5]);
    expect(filterStatement(s, { ...all, q: "pfa-00000003" }, words).map((e) => e.seq)).toEqual([3]);
    expect(filterStatement(s, { ...all, type: "withdrawal" }, words).map((e) => e.seq)).toEqual([6]);
    expect(filterStatement(s, { ...all, reason: "referral_expired" }, words).map((e) => e.seq)).toEqual([3]);
    expect(filterStatement(s, { ...all, founderId: "f2" }, words).length).toBe(2);
    expect(filterStatement(s, { ...all, from: "2026-12-16" }, words).length).toBe(0);
    expect(filterStatement(s, { ...all, to: "2026-12-15" }, words).length).toBe(6);
  });
  it("writes amounts the way a statement does", () => {
    expect(signedMoney(10_000)).toBe("+$100.00");
    expect(signedMoney(-123_456)).toBe("-$1,234.56");
    expect(signedMoney(0)).toBe("$0.00");
  });
  it("stays Owner only: the statement is read after the Owner check and behind the personal staff code", () => {
    const server = readFileSync("src/lib/founderProgram.server.ts", "utf8"), fns = readFileSync("src/lib/founderProgram.functions.ts", "utf8");
    const body = server.slice(server.indexOf("export async function ownerStatement("));
    expect(body.indexOf("isOwner(actor)")).toBeGreaterThan(-1);
    expect(body.indexOf("isOwner(actor)")).toBeLessThan(body.indexOf("db."));
    expect(fns).toMatch(/getFounderStatementFn[\s\S]{0,400}assertStaffCodeUnlocked\(context\.supabase\); return ownerStatement\(/);
  });
});
