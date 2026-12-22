import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { AUTO_PART_SUBCATEGORIES, VEHICLE_SUBCATEGORIES, VEHICLE_COMING_SOON, isVehicleSubcategory, readsAsVehicle, vehicleLockMessage, vehicleLockProblem } from "./vehicleLock";
import { SHOPPING_DEPARTMENTS } from "./categoryShoppingConfig";
import { classificationProblem, detailFields, filterFields, validateProductDetails } from "./marketplaceDepartments";
import { emptyListingForm, validateListingForm } from "./listingEditor";
import { validateBulkItem } from "./bulkListings";

// The same examples the database rehearsal checks, so screens and database cannot disagree unnoticed.
const cases = readFileSync(resolve(__dirname, "../../release-candidates/vehicle-lock/cases.tsv"), "utf8").split("\n").filter(Boolean).map((l) => l.split("\t"));

describe("Temporary Automotive Vehicle Lock", () => {
  it("has the announcement in all seven languages", () => {
    for (const lang of ["es", "fr", "de", "pt", "ja", "zh"]) {
      const bundle = JSON.parse(readFileSync(resolve(__dirname, `../i18n/p2/${lang}.json`), "utf8")) as Record<string, string>;
      for (const text of Object.values(VEHICLE_COMING_SOON)) expect(bundle[text], `${lang}: ${text}`).toBeTruthy();
    }
  });
  it("locks the seven complete-vehicle categories the Owner named", () => {
    expect([...VEHICLE_SUBCATEGORIES]).toEqual(["Cars & SUVs", "Trucks", "Motorcycles", "ATVs & UTVs", "RVs & Campers", "Commercial Vehicles", "Trailers & Other Vehicles"]);
    for (const v of VEHICLE_SUBCATEGORIES) expect(isVehicleSubcategory(v), v).toBe(true);
    expect(isVehicleSubcategory("Vehicles")).toBe(true);
  });
  it("keeps parts and accessories open", () => {
    for (const p of AUTO_PART_SUBCATEGORIES) {
      expect(isVehicleSubcategory(p), p).toBe(false);
      expect(vehicleLockProblem({ department: "automotive", title: "Item", product_details: { type: p } }, false), p).toBeNull();
    }
    expect([...AUTO_PART_SUBCATEGORIES]).toEqual(expect.arrayContaining(["Parts", "Tires & Wheels", "Automotive Electronics", "Tools", "Detailing Supplies", "Accessories"]));
  });
  it("marks only vehicle subcategories of Automotive as Coming Soon", () => {
    const auto = SHOPPING_DEPARTMENTS.find((d) => d.value === "automotive")!;
    expect(auto.subcategories.filter((s) => s.vehicle).map((s) => s.label)).toEqual([...VEHICLE_SUBCATEGORIES]);
    for (const d of SHOPPING_DEPARTMENTS.filter((x) => x.value !== "automotive")) expect(d.subcategories.some((s) => s.vehicle), d.value).toBe(false);
  });
  it.each(cases)("%s: %s / %s", (want, department, title, description) => {
    expect(readsAsVehicle({ department, title, description })).toBe(want === "yes");
  });
  it("vehicle details under a parts subcategory still count as a vehicle", () => {
    expect(readsAsVehicle({ department: "automotive", title: "Nice item", product_details: { type: "Parts", mileage: "50000" } })).toBe(true);
    expect(readsAsVehicle({ department: "automotive", title: "Nice item", product_details: { type: "Parts", vin_masked: "1HGCM826*****4352" } })).toBe(true);
  });
  it("stops nothing once the Owner has opened vehicle sales", () => {
    expect(vehicleLockProblem({ department: "automotive", title: "2015 Honda Civic", product_details: { type: "Cars & SUVs" } }, true)).toBeNull();
    expect(vehicleLockProblem({ department: "automotive", title: "2015 Honda Civic", product_details: { type: "Cars & SUVs" } }, false)).toBe(VEHICLE_COMING_SOON.seller);
  });
  it("recognises the database refusal and leaves other errors alone", () => {
    expect(vehicleLockMessage(new Error("Vehicle sales are coming soon on PullBid Live. (VEHICLE_SALES_COMING_SOON)"))).toBe(VEHICLE_COMING_SOON.seller);
    expect(vehicleLockMessage({ message: "x VEHICLE_SALES_COMING_SOON" })).toBe(VEHICLE_COMING_SOON.seller);
    expect(vehicleLockMessage(new Error("duplicate key"))).toBeNull();
  });
  it("shows the Owner's wording", () => {
    expect(VEHICLE_COMING_SOON.title).toBe("PullBid Live Automotive — Coming Soon");
    expect(VEHICLE_COMING_SOON.body).toBe("We're preparing a secure vehicle marketplace for private sellers and dealerships. Stay tuned for our upcoming automotive experience.");
  });
  it("an automotive part needs a brand, never mileage or an odometer", () => {
    expect(detailFields("automotive", "Parts")).toEqual(["brand", "part_number", "fits"]);
    expect(classificationProblem("automotive", "automotive", { type: "Parts", brand: "Bosch" })).toBeNull();
    expect(validateProductDetails({ type: "Parts", brand: "Bosch" }, "automotive")).toBeNull();
    expect(filterFields("automotive")).toEqual(["brand"]);
    expect(filterFields("automotive", true)).toContain("max_mileage");
  });
  it("the listing form refuses a vehicle, even as a draft, and accepts a part", () => {
    const base = { ...emptyListingForm(), department: "automotive", category: "automotive", desc: "d" };
    const ctx = { mode: "create" as const, pickupOpen: false, pickupPlaceIds: [], draft: true };
    expect(validateListingForm({ ...base, title: "2015 Honda Civic", productDetails: { type: "Cars & SUVs" } }, ctx)?.message).toBe(VEHICLE_COMING_SOON.seller);
    expect(validateListingForm({ ...base, title: "2015 Honda Civic", productDetails: { type: "Parts" } }, ctx)?.message).toBe(VEHICLE_COMING_SOON.seller);
    expect(validateListingForm({ ...base, title: "Front bumper for 2015 Honda Civic", productDetails: { type: "Parts", brand: "Honda" } }, ctx)).toBeNull();
    expect(validateListingForm({ ...base, title: "2015 Honda Civic", productDetails: { type: "Cars & SUVs" } }, { ...ctx, vehiclesOpen: true })).toBeNull();
  });
  it("bulk selling refuses a vehicle title", () => {
    const item = { vaultId: "v", title: "2018 Ford F-150 XLT 82,000 miles", photos: ["a", "b"], price: "5", condition: "NM" as const, quantity: "1", sell: true, offers: false, trade: false, tradeEligible: false, category: "pokemon" };
    expect(validateBulkItem(item)).toBe(VEHICLE_COMING_SOON.seller);
  });
  it("the listing form accepts local pickup wording without opening the pickup program", () => {
    const form = { ...emptyListingForm(), department: "collectibles", category: "other", title: "2024 Panini Prizm Box", desc: "Local pickup available" };
    const ctx = { mode: "create" as const, pickupOpen: false, pickupPlaceIds: [], draft: true };
    expect(validateListingForm(form, ctx)).toBeNull();
  });
});
