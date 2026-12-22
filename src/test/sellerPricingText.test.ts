import { describe, expect, it } from "vitest";
import { COMPARISON_GROUPS, VARIES } from "@/components/pricing/PlatformComparison";
import { ECOSYSTEM_AREAS } from "@/components/pricing/EcosystemDiagram";
import { PROMO_STATUS } from "@/components/seller/SellerRatePanel";
import { TIER_EVENT_TEXT } from "@/components/seller/SellerRateParts";
import { SELLER_TIERS } from "@/lib/sellerTiers";
import { PROMO_SHORT, PROMO_SUMMARY } from "@/lib/introPromotion";
import es from "@/i18n/p2/es.json";
import fr from "@/i18n/p2/fr.json";
import de from "@/i18n/p2/de.json";
import pt from "@/i18n/p2/pt.json";
import ja from "@/i18n/p2/ja.json";
import zh from "@/i18n/p2/zh.json";

const bundles: Record<string, Record<string, string>> = { es, fr, de, pt, ja, zh };

/** Sentences these pages translate from a list rather than from text written inside tx("…"), so the general check cannot see them. */
const listed = [
  ...SELLER_TIERS.map((t) => t.name), VARIES,
  ...COMPARISON_GROUPS.flatMap((g) => [g.title, ...g.rows.flatMap((r) => [r.feature, r.ours])]),
  ...ECOSYSTEM_AREAS.flatMap((a) => [a.name, a.text]),
  ...Object.values(TIER_EVENT_TEXT), ...Object.values(PROMO_STATUS), PROMO_SUMMARY, PROMO_SHORT,
];

describe("seller pricing pages in seven languages", () => {
  it("covers the tier names, the comparison rows and the diagram labels", () => {
    expect(SELLER_TIERS).toHaveLength(7);
    expect(ECOSYSTEM_AREAS).toHaveLength(8);
    expect(listed.length).toBeGreaterThan(90);
  });
  it("has all six translations for each, with its placeholders", () => {
    const missing: string[] = [];
    for (const sentence of new Set(listed)) for (const [language, bundle] of Object.entries(bundles)) {
      const text = bundle[sentence], placeholders = sentence.match(/{{\w+}}/g) ?? [];
      if (!text?.trim() || !placeholders.every((p) => text.includes(p))) missing.push(`${language}: ${sentence}`);
    }
    expect(missing).toEqual([]);
  });
  it("never names another company in the comparison", () => {
    for (const g of COMPARISON_GROUPS) for (const r of g.rows) expect(`${r.feature} ${r.ours}`).not.toMatch(/ebay|whatnot|etsy|amazon|mercari|tcgplayer|facebook|instagram|tiktok/i);
  });
});
