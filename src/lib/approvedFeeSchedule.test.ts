import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { APPROVED_FEE_SCHEDULE as S, FEE_SCHEDULE_HISTORY, FEE_SCHEDULE_VERSION, sellingFeeShort, sellingFeeTerms } from "./approvedFeeSchedule";
import { marketplaceBuyerPlatformFeeCents, tieredCommissionCents, vipCreditCents } from "./feePolicy";
import { liveFeeRules, marketplaceProcessingMode } from "./processingPolicy";

describe("approved fee schedule: what members read is what the payment calculations do", () => {
  it("Marketplace and Live Auctions have no buyer platform fee", () => {
    expect(S.buyerPlatformFee).toEqual({ marketplaceCents: 0, liveRate: 0 });
    for (const cents of [100, 2_000, 25_000, 1_000_000]) expect(marketplaceBuyerPlatformFeeCents(cents)).toBe(0);
    for (const funding of ["credit", "debit", "prepaid", null]) expect(liveFeeRules({ card: { funding, buyerCountry: "US", buyerState: "NY" } }).platformFeeCents).toBe(0);
  });
  it("Live: no payment counter; a permitted US credit card pays a capped line, every other case is seller-paid", () => {
    expect(S.cardProcessing.live).toMatchObject({ paymentCounter: null, buyerMaxRate: 0.03, fixedAmountPerCombinedPayment: 1 });
    expect(liveFeeRules({ card: { funding: "credit", buyerCountry: "US", buyerState: "NY" } })).toMatchObject({ mode: "buyer", buyerProcessingCapRate: S.cardProcessing.live.buyerMaxRate });
    expect(liveFeeRules({ card: { funding: "debit", buyerCountry: "US", buyerState: "NY" } }).mode).toBe("seller_absorbed");
    for (const st of S.cardProcessing.live.sellerPaysInStates) expect(liveFeeRules({ card: { funding: "credit", buyerCountry: "US", buyerState: st } }).mode).toBe("seller_absorbed");
  });
  it("Marketplace: the buyer pays card processing on real payments", () => {
    expect(S.cardProcessing.marketplacePaidBy).toBe("buyer");
    expect(marketplaceProcessingMode("live", undefined)).toBe("buyer");
  });
  it("commission is 5% on the first $500 of the week and 8% above", () => {
    expect(S.commission).toEqual({ baseRate: 0.05, weeklyTierCents: 50_000, upperRate: 0.08 });
    expect(tieredCommissionCents(0, 50_000)).toBe(2_500);
    expect(tieredCommissionCents(50_000, 10_000)).toBe(800);
    expect(tieredCommissionCents(45_000, 10_000)).toBe(250 + 400);
  });
  it("VIP review starts at $6,500 of weekly delivered sales and credits back to a flat 5%", () => {
    expect(S.vipReview).toEqual({ weeklyDeliveredCents: 650_000, approvedRate: 0.05 });
    expect(vipCreditCents(649_999)).toBe(0);
    expect(vipCreditCents(650_000)).toBe(2_500 + 48_000 - 32_500);
  });
  it("first-time seller promotion is 5% from the first paid sale, at least 14 days, until 15 eligible paid sales, never past $3,000", () => {
    expect(S.firstTimeSeller).toEqual({ rate: 0.05, days: 14, minSales: 15, capCents: 300_000, startsWith: "first_paid_sale" });
  });
  it("agreements state the seven tiers that are charged, never the retired weekly rule", () => {
    for (const who of ["you", "seller"] as const) {
      const text = sellingFeeTerms(who);
      for (const part of ["8%", "Bronze 7% from $15,000", "Silver 6% from $35,000", "Gold 5% from $65,000", "Platinum 4.5% from $100,000", "Diamond 4% from $150,000", "Elite 3% from $200,000", "keeps its rate for 30 days", "a fee already charged does not change"]) expect(text, part).toContain(part);
      expect(text).not.toMatch(/week|\$500|Monday/);
    }
    expect(sellingFeeShort()).toBe("8% to begin with, down to 3% by seller tier");
    for (const file of ["src/routes/legal.seller-agreement.tsx", "src/routes/legal.seller-host-agreement.tsx", "src/routes/legal.important-notice.tsx", "src/routes/profile.tsx", "src/routes/seller.shipping-analytics.tsx"]) {
      const code = readFileSync(file, "utf8");
      expect(code, file).toMatch(/sellingFee(Terms|Short)\(/);
      expect(code, file).not.toMatch(/weeklyTierCents|upperRate/);
    }
  });
  it("the current version is the newest history line", () => {
    expect(FEE_SCHEDULE_HISTORY.at(-1)?.version).toBe(FEE_SCHEDULE_VERSION);
  });
  it("no page carries the removed Live buyer fee or a payment counter", () => {
    const files: string[] = [];
    const walk = (dir: string) => { for (const e of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, e.name); if (e.isDirectory()) walk(p); else if (/\.tsx$/.test(e.name)) files.push(p); } };
    walk("src/routes"); walk("src/components");
    const stale = files.filter((f) => /2% platform fee|first 5 paid transactions|6th transaction|transactions 1–5|first 3 pa|4th (payment|transaction)|before buyer-side processing is waived/.test(readFileSync(f, "utf8")));
    expect(stale).toEqual([]);
  });
});
