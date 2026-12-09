import { describe, expect, it } from "vitest";
import { carrierCheckApplies, interpretCarrierCheck } from "./addressCheck";

const typed = { street: "123 main st apt 4", city: "brooklyn", state: "ny", zip: "11201", country: "US" };

describe("carrier address check", () => {
  it("applies to United States addresses only", () => {
    expect(carrierCheckApplies("us")).toBe(true);
    expect(carrierCheckApplies("CA")).toBe(false);
    expect(carrierCheckApplies(null)).toBe(false);
  });
  it("never blocks when the carrier gives no clear answer", () => {
    expect(interpretCarrierCheck(typed, null).status).toBe("unavailable");
    expect(interpretCarrierCheck(typed, { validation_results: {} }).status).toBe("unavailable");
  });
  it("reports an address the carrier could not confirm, with its reasons", () => {
    const c = interpretCarrierCheck(typed, { validation_results: { is_valid: false, messages: [{ text: "Address not found." }] } });
    expect(c).toEqual({ status: "unconfirmed", reasons: ["Address not found."], suggestion: null });
  });
  it("offers no suggestion when the carrier's version only differs in letter case or punctuation", () => {
    const c = interpretCarrierCheck(typed, { validation_results: { is_valid: true }, street1: "123 MAIN ST APT 4", city: "BROOKLYN", state: "NY", zip: "11201-1234" });
    expect(c).toEqual({ status: "verified", reasons: [], suggestion: null });
  });
  it("suggests the carrier's corrected address when it really differs", () => {
    const c = interpretCarrierCheck(typed, { validation_results: { is_valid: true }, street1: "123 MAIN ST", street2: "APT 4", city: "BROOKLYN", state: "NY", zip: "11217-1234" });
    expect(c.status).toBe("verified");
    expect(c.suggestion).toEqual({ street: "123 MAIN ST, APT 4", city: "BROOKLYN", state: "NY", zip: "11217-1234" });
  });
});
