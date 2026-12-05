import { describe, expect, it } from "vitest";
import { carrierToken, detectCarrierFromTracking } from "./carrierTracking";

describe("carrier for a hand-typed tracking number", () => {
  it("uses the carrier the seller picked", () => {
    expect(carrierToken("USPS", "anything")).toBe("usps");
    expect(carrierToken("UPS", null)).toBe("ups");
    expect(carrierToken("FedEx", null)).toBe("fedex");
    expect(carrierToken("DHL Express", null)).toBe("dhl_express");
  });
  it("never confuses USPS with UPS", () => {
    expect(carrierToken("usps", null)).toBe("usps");
  });
  it("cannot follow an 'Other' carrier", () => {
    expect(carrierToken("Other", "9400111899223817426912")).toBeNull();
  });
  it("works the carrier out from the number when none was picked", () => {
    expect(detectCarrierFromTracking("1Z999AA10123456784")).toBe("ups");
    expect(detectCarrierFromTracking("9400 1118 9922 3817 4269 12")).toBe("usps");
    expect(detectCarrierFromTracking("EA123456789US")).toBe("usps");
    expect(detectCarrierFromTracking("123456789012")).toBe("fedex");
    expect(detectCarrierFromTracking("1234567890")).toBe("dhl_express");
    expect(carrierToken("", "1Z999AA10123456784")).toBe("ups");
  });
  it("gives up on numbers that match no carrier", () => {
    expect(detectCarrierFromTracking("ABC")).toBeNull();
    expect(carrierToken(null, "")).toBeNull();
  });
});
