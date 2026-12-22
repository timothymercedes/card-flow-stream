import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { INTRO_PROMO_CAP_CENTS, INTRO_PROMO_DAYS, INTRO_PROMO_MIN_SALES } from "@/lib/introPromotion";
import { firstTimeOfferTerms } from "@/lib/approvedFeeSchedule";

const dir = "release-candidates/promo-first-sale";
const schema = readFileSync(`${dir}/schema.sql`, "utf8");

describe("New Seller Launch Promotion: database package and website state the same rule (Owner, Dec 22 2026)", () => {
  it("the database uses the website's 14 days, 15 eligible paid sales and $3,000", () => {
    expect(schema).toContain(`interval '${INTRO_PROMO_DAYS * 24} hours'`);
    expect(schema).toContain(`min_sales integer NOT NULL DEFAULT ${INTRO_PROMO_MIN_SALES}`);
    expect(schema).toContain(`NEW.cap_cents <> ${INTRO_PROMO_CAP_CENTS}`);
    expect(schema).toContain("AND coalesce(o.paid_at, e.first_sale_at) <= _at");
    expect(schema).not.toContain("AND coalesce(o.delivered_at, o.carrier_delivered_at) <= _at");
  });
  it("the period starts with the first paid sale and approval sets no end date", () => {
    expect(schema).toMatch(/SET first_sale_at = _paid_at, first_sale_order_id = _order_id, expires_at = _paid_at \+ interval '336 hours'/);
    expect(readFileSync("src/lib/accountSecurity.server.ts", "utf8")).not.toMatch(/expires_at: /);
  });
  it("browsers cannot run the new steps", () => {
    expect(schema).toMatch(/REVOKE ALL ON FUNCTION public\.intro_promo_completed_sales\(uuid, timestamptz\), public\.intro_promo_open\(uuid, timestamptz\),\s+public\.intro_promo_start_clock\(uuid, timestamptz\), public\.intro_promo_progress\(uuid, timestamptz\) FROM PUBLIC, anon, authenticated;/);
  });
  it("the isolated rehearsal passed every check", () => {
    const out = readFileSync(`${dir}/rehearsal-output.txt`, "utf8");
    expect(out).toMatch(/ALL PASS: 26 checks/);
    expect(out).not.toMatch(/FAILED|NOT REFUSED|wrong refusal/);
  });
  it("the Seller Agreement states every part of the offer", () => {
    const text = firstTimeOfferTerms();
    for (const part of ["5% starting with your first paid sale", "at least 14 days", "fewer than 15 sales", "a completed sale is an eligible successful payment; delivery is not required", "$3,000 in eligible delivered merchandise sales is the absolute limit", "including during an extension", "once per verified person or business", "an account linked to you"]) expect(text, part).toContain(part);
    expect(text).not.toMatch(/whichever comes first/);
  });
});
