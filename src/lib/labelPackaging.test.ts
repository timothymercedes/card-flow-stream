import { describe, expect, it } from "vitest";
import { LABEL_PACKAGE_KEYS, envelopeOffered, missingMeasures, packageMeasure, packagesFor, recommendPackage } from "./labelPackaging";

const seller = { enabled: true, maxValueUsd: 20 };
const card = { category: "pokemon", department: "collectibles", title: "Jolteon holo", quantity: 1, valueUsd: 2 };
const shirt = { category: "clothing", department: "fashion", title: "Vintage band t-shirt", quantity: 1, valueUsd: 25 };

describe("universal label packaging", () => {
  it("offers envelopes, padded and poly mailers, three box sizes and custom packaging", () => {
    expect([...LABEL_PACKAGE_KEYS]).toEqual(["envelope", "padded_mailer", "poly_mailer", "small_box", "medium_box", "large_box", "custom"]);
  });
  it("shows the card envelope only for eligible products", () => {
    expect(envelopeOffered(card, seller)).toBe(true);
    expect(packagesFor(card, seller)).toContain("envelope");
    expect(packagesFor(shirt, seller)).not.toContain("envelope");
    expect(packagesFor({ ...card, valueUsd: 45 }, seller)).not.toContain("envelope");
    expect(packagesFor({ ...card, title: "PSA 10 Jolteon" }, seller)).not.toContain("envelope");
    expect(packagesFor(card, { enabled: false, maxValueUsd: 20 })).not.toContain("envelope");
    expect(packagesFor(shirt, seller)).toEqual(["padded_mailer", "poly_mailer", "small_box", "medium_box", "large_box", "custom"]);
  });
  it("recommends from the product's own size, weight and quantity", () => {
    expect(recommendPackage(card, seller)).toBe("envelope");
    expect(recommendPackage({ ...shirt, weightOz: 7, lengthIn: 11, widthIn: 9, heightIn: 1 }, seller)).toBe("poly_mailer");
    expect(recommendPackage({ ...shirt, weightOz: 7, lengthIn: 11, widthIn: 9, heightIn: 1, quantity: 4 }, seller)).toBe("medium_box");
    expect(recommendPackage({ title: "Desk lamp", weightOz: 40, lengthIn: 16, widthIn: 8, heightIn: 8 }, seller)).toBe("large_box");
    expect(recommendPackage({ title: "Floor rug", lengthIn: 60, widthIn: 12, heightIn: 12 }, seller)).toBe("custom");
    expect(recommendPackage({ title: "Phone case", weightOz: 3 }, seller)).toBe("padded_mailer");
  });
  it("fills in the package from product data and asks for a weight only when none is known", () => {
    const known = packageMeasure("poly_mailer", { ...shirt, weightOz: 7, quantity: 2 });
    expect(known).toEqual({ measure: { weightOz: 15, lengthIn: 12, widthIn: 10, heightIn: 2 }, source: "listing" });
    const unknown = packageMeasure("small_box", shirt);
    expect(unknown.source).toBe("missing");
    expect(missingMeasures(unknown.measure)).toEqual(["packed weight (oz)"]);
    expect(missingMeasures(packageMeasure("custom", shirt).measure)).toEqual(["packed weight (oz)", "length (in)", "width (in)", "height (in)"]);
    expect(packageMeasure("padded_mailer", { ...card, title: "PSA 10 Jolteon" }).source).toBe("typical");
  });
  it("keeps what the seller already confirmed for the order", () => {
    const m = packageMeasure("small_box", shirt, { weightOz: 9, lengthIn: 10, widthIn: 8, heightIn: 3 });
    expect(m).toEqual({ measure: { weightOz: 9, lengthIn: 10, widthIn: 8, heightIn: 3 }, source: "confirmed" });
  });
});
