import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { INTRO_PROMO_CAP_CENTS, INTRO_PROMO_DAYS, INTRO_PROMO_MIN_SALES, INTRO_PROMO_RATE } from "./introPromotion";
import {
  PROMO_ANNOUNCEMENT_LINES, PROMO_ANNOUNCEMENT_SCHEDULE, PROMO_TERMS_PATH, promoAnnouncementVisible, promoFigures, promoInSchedule, promoOfferActive, promoQuietPath,
} from "./promoAnnouncement";
import es from "@/i18n/p2/es.json";
import ja from "@/i18n/p2/ja.json";

const on = { promoReleased: true, sellerSalesOpen: true };
const now = Date.parse("2026-12-11T12:00:00Z");

describe("seller launch promotion strip", () => {
  it("advertises exactly the approved terms: 5%, at least 14 days, 15 eligible paid sales, up to $3,000 (Owner, Dec 22 2026)", () => {
    expect([INTRO_PROMO_RATE, INTRO_PROMO_DAYS, INTRO_PROMO_MIN_SALES, INTRO_PROMO_CAP_CENTS]).toEqual([0.05, 14, 15, 300_000]);
    expect(promoFigures()).toEqual({ rate: "5%", days: 14, sales: 15, cap: "$3,000" });
  });

  it("writes no figure by hand, so the strip cannot drift from the commission rules", () => {
    for (const line of PROMO_ANNOUNCEMENT_LINES) expect(line).not.toMatch(/\d/);
    for (const file of ["src/components/PromoMarquee.tsx", "src/routes/promotions.seller-launch.tsx"]) {
      expect(readFileSync(file, "utf8")).not.toMatch(/3%|\$3,000|14 days|5%|8%|\$500/);
    }
  });

  it("never promises the offer to every signup", () => {
    const text = PROMO_ANNOUNCEMENT_LINES.join(" ");
    expect(text).toMatch(/eligible new sellers/);
    expect(text).toMatch(/not when you sign up/);
    expect(text).toMatch(/Once per verified seller/);
    expect(text).not.toMatch(/every|all (new )?(sellers|members|signups)|guaranteed|automatic(ally)? get/i);
  });

  it("states the first-sale start, the 14 days, the 15 sales, the absolute limit and what does not change (Owner's terms, Dec 22 2026)", () => {
    const [first, second, third] = PROMO_ANNOUNCEMENT_LINES;
    expect(first).toMatch(/\{\{rate\}\} commission from their first paid sale, for at least \{\{days\}\} days and until \{\{sales\}\} eligible paid sales, on up to \{\{cap\}\} in delivered sales/);
    expect(second).toMatch(/starts with your first paid sale after PullBid Live approves your promotional enrollment/);
    expect(third).toMatch(/Only sales up to \{\{cap\}\} get \{\{rate\}\}, and that limit ends the offer even during an extension/);
    expect(third).toMatch(/Processing fees are unchanged/);
    expect(third).toMatch(/Terms apply/);
    expect(PROMO_ANNOUNCEMENT_LINES.join(" ")).not.toMatch(/whichever comes first/);
  });

  it("shows only while the promotion AND real seller sales are both switched on", () => {
    expect(promoOfferActive(on, now)).toBe(true);
    expect(promoOfferActive({ promoReleased: true, sellerSalesOpen: false }, now)).toBe(false);
    expect(promoOfferActive({ promoReleased: false, sellerSalesOpen: true }, now)).toBe(false);
    expect(promoOfferActive(null, now)).toBe(false);
    expect(promoOfferActive(undefined, now)).toBe(false);
    expect(promoOfferActive({ promoReleased: "true", sellerSalesOpen: 1 } as never, now)).toBe(false);
  });

  it("respects a start and an end date, and treats an unreadable date as closed", () => {
    const window = { startsAt: "2026-12-10T00:00:00Z", endsAt: "2026-12-20T00:00:00Z" };
    expect(promoInSchedule(Date.parse("2026-12-09T23:59:59Z"), window)).toBe(false);
    expect(promoInSchedule(Date.parse("2026-12-10T00:00:00Z"), window)).toBe(true);
    expect(promoInSchedule(Date.parse("2026-12-19T23:59:59Z"), window)).toBe(true);
    expect(promoInSchedule(Date.parse("2026-12-20T00:00:00Z"), window)).toBe(false);
    expect(promoOfferActive(on, Date.parse("2026-12-21T00:00:00Z"), window)).toBe(false);
    expect(promoInSchedule(now, { startsAt: null, endsAt: "soon" })).toBe(false);
    expect(promoInSchedule(now, PROMO_ANNOUNCEMENT_SCHEDULE)).toBe(true);
  });

  it("stays off paying, sign-in, policy and staff pages", () => {
    for (const path of ["/cart", "/checkout", "/bazaar/checkout", "/auth", "/admin", "/admin/boosts", "/store-editor", "/legal/tos", "/pickup/abc"]) {
      expect(promoQuietPath(path), path).toBe(true);
      expect(promoAnnouncementVisible({ state: on, now, path })).toBe(false);
    }
    for (const path of ["/", "/market", "/sell", "/cartoons", PROMO_TERMS_PATH]) expect(promoAnnouncementVisible({ state: on, now, path }), path).toBe(true);
  });

  it("is translated with the figures left as placeholders", () => {
    for (const line of PROMO_ANNOUNCEMENT_LINES) {
      for (const bundle of [es, ja] as Record<string, string>[]) {
        expect(bundle[line], line).toBeTruthy();
        expect((bundle[line]!.match(/\{\{\w+\}\}/g) ?? []).sort()).toEqual((line.match(/\{\{\w+\}\}/g) ?? []).sort());
        expect(bundle[line]).not.toMatch(/\d{2}|%|\$/);
      }
    }
  });

  it("the public state check reads only the two existing switches", () => {
    const source = readFileSync("src/lib/promoAnnouncement.functions.ts", "utf8");
    expect(source).toMatch(/INTRO_PROMO_RELEASED/);
    expect(source).toMatch(/LIVE_SELLER_SALES_RELEASED/);
    expect(source).not.toMatch(/supabase|promotion_enrollments|\.from\(/);
  });
});
