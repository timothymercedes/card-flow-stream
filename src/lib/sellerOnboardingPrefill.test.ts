import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sellerPrefill, sellerStoreUrl, splitName, usPhone, SELLER_PRODUCT_DESCRIPTION } from "./sellerOnboardingPrefill";

const member = { email: "sam@example.com", fullName: "Sam  Lee Jones", username: "SamCards", phone: "(212) 555-0142", phoneVerified: true,
  addressLine1: "1 Main St", addressCity: "Albany", addressState: "ny", addressZip: "12207", addressCountry: "US" };

describe("seller onboarding prefill", () => {
  it("fills in everything already collected for an individual seller, with the store page as the website", () => {
    expect(sellerPrefill(member, "individual")).toEqual({
      business_type: "individual",
      business_profile: { url: "https://pullbidlive.com/seller/SamCards", product_description: SELLER_PRODUCT_DESCRIPTION },
      individual: { first_name: "Sam", last_name: "Lee Jones", email: "sam@example.com", phone: "+12125550142",
        address: { line1: "1 Main St", city: "Albany", state: "NY", postal_code: "12207", country: "US" } },
    });
  });
  it("leaves a registered business to answer the company questions itself", () => {
    const p = sellerPrefill(member, "business");
    expect(p.business_type).toBeUndefined();
    expect(p.individual).toBeUndefined();
    expect(p.business_profile?.url).toBe("https://pullbidlive.com/seller/SamCards");
  });
  it("never passes on an unconfirmed phone, a partial or foreign address, or a guessed name", () => {
    expect(sellerPrefill({ ...member, phoneVerified: false }, "individual").individual?.phone).toBeUndefined();
    expect(sellerPrefill({ ...member, addressZip: "" }, "individual").individual?.address).toBeUndefined();
    expect(sellerPrefill({ ...member, addressCountry: "CA" }, "individual").individual?.address).toBeUndefined();
    expect(splitName("Sam")).toBeUndefined();
    expect(splitName("Sam <b>")).toBeUndefined();
    expect(usPhone("555-0142")).toBeUndefined();
    expect(usPhone("+1 212 555 0142")).toBe("+12125550142");
    expect(sellerStoreUrl("bad name/..")).toBeUndefined();
    expect(sellerPrefill({}, "individual")).toEqual({ business_type: "individual", business_profile: { product_description: SELLER_PRODUCT_DESCRIPTION } });
  });
  it("never sends what the provider must verify itself, and only prefills an account that does not exist yet", () => {
    const keys = JSON.stringify(sellerPrefill(member, "individual"));
    for (const k of ["dob", "ssn", "id_number", "external_account", "tos_acceptance", "verification", "mcc"]) expect(keys).not.toContain(k);
    const fn = readFileSync(new URL("./stripe-connect.functions.ts", import.meta.url), "utf8");
    expect(fn.match(/accounts\.create\(/g)?.length).toBe(2); // the prefilled request and its plain fallback, both inside "no account yet"
    expect(fn).not.toMatch(/accounts\.update\(/);
    expect(fn.indexOf("if (!stripeAccountId) {")).toBeLessThan(fn.indexOf("sellerPrefill("));
    // One key per seller whatever they chose, so two requests can never create two accounts.
    expect(fn.match(/idempotencyKey: baseKey/g)?.length).toBe(2);
    expect(fn).not.toMatch(/prefill1/);
  });
});
