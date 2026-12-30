import { describe, expect, it } from "vitest";
import { addressRefusal } from "@/lib/shippingProviders.server";
import { stateCode } from "@/lib/tax/taxAddress";

describe("a buyer address the carrier refuses", () => {
  it("tells the seller the carrier's own reason instead of a bare refusal", () => {
    const body = { to_address: { verifications: { delivery: { success: false, errors: [{ message: "Address not found" }, { message: "Address not found" }, { message: "Missing secondary information" }] } } } };
    expect(addressRefusal(body)).toBe("The buyer's address couldn't be verified: Address not found; Missing secondary information. Message the buyer to confirm it.");
  });
  it("keeps the plain wording when the carrier gives no reason, and says nothing when the address passed or was not checked", () => {
    expect(addressRefusal({ to_address: { verifications: { delivery: { success: false } } } })).toBe("The buyer's address couldn't be verified. Message the buyer to confirm it.");
    expect(addressRefusal({ to_address: { verifications: { delivery: { success: true } } } })).toBeNull();
    expect(addressRefusal({ to_address: null })).toBeNull();
  });
  it("sends carriers the two-letter state for an address saved with the state's full name", () => {
    expect(stateCode("New York")).toBe("NY");
    expect(stateCode("ny")).toBe("NY");
  });
});
