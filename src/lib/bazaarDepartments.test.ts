import { describe, it, expect } from "vitest";
import { guessBazaarDepartment, resolveBazaarDepartment, BAZAAR_DEPARTMENTS } from "./bazaarDepartments";
import { departmentForProduct } from "./suppliers/cjBulk";

const DEPTS = BAZAAR_DEPARTMENTS as readonly string[];

describe("bazaar department classification", () => {
  it("sorts real untagged items into their own department", () => {
    expect(guessBazaarDepartment("TESERY Model 3 / Y Door Panel Trim - Carbon Fiber Interior Mods")).toBe("Automotive");
    expect(guessBazaarDepartment("Wireless Bluetooth Earphones")).toBe("Electronics");
    expect(guessBazaarDepartment("Lace High Heels")).toBe("Footwear");
    expect(guessBazaarDepartment("Seamless Back Shaping Underwear")).toBe("Fashion");
    expect(guessBazaarDepartment("Sports Fitness Resistance Bands")).toBe("Sports & Outdoors");
    expect(guessBazaarDepartment("Fish Crumbles for Cats | All-Natural Fish Cat Treats")).toBe("Home");
    expect(guessBazaarDepartment("Retro Movie Poster")).toBe("Collectibles");
    expect(guessBazaarDepartment("Stainless Steel Drill Bit Set")).toBe("Tools");
  });
  it("leaves an unrecognizable product unclassified instead of guessing", () => {
    expect(guessBazaarDepartment("Mystery Widget 9000")).toBeNull();
    expect(guessBazaarDepartment(null)).toBeNull();
    expect(guessBazaarDepartment("   ")).toBeNull();
  });
  it("keeps a department staff already chose and only fills blanks", () => {
    expect(resolveBazaarDepartment("Fashion", ["Lace High Heels"])).toBe("Fashion");
    expect(resolveBazaarDepartment(null, ["Lace High Heels"])).toBe("Footwear");
    expect(resolveBazaarDepartment("Not A Department", ["Lace High Heels"])).toBe("Footwear");
  });
  it("trusts the product's words over a broad CJ category, and the category when words say nothing", () => {
    expect(departmentForProduct("Apparel & Accessories", "Women's Leather Ankle Boots")).toBe("Footwear");
    expect(departmentForProduct("Apparel & Accessories", "Mystery Widget 9000")).toBe("Fashion");
    expect(departmentForProduct("Home & Garden", "Mystery Widget 9000")).toBe("Home");
  });
  it("never returns a department outside the published list", () => {
    const titles = ["Tesla Valve Stem Caps", "Gaming Thumbsticks", "Cat Treats", "Art Print", "Yoga Mat", "Soy Candle", "Gold Ring", "Kids Puzzle", "Face Serum", "Screwdriver Set", "Random Thing"];
    for (const t of titles) {
      const d = guessBazaarDepartment(t);
      if (d) expect(DEPTS).toContain(d);
    }
  });
});
