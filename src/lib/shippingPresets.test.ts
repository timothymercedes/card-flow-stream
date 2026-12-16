import { describe, expect, it } from "vitest";
import { pickRecommendedRate, sortRatesCheapestFirst } from "./shippingPresets";

describe("automatic carrier selection", () => {
  const rates = [
    { objectId: "ups", provider: "UPS", service: "Ground Saver", amount: "7.25" },
    { objectId: "usps", provider: "USPS", service: "Ground Advantage", amount: "8.00" },
    { objectId: "fedex", provider: "FedEx", service: "Ground", amount: "9.50" },
  ];

  it("selects the lowest total rate even when it is not USPS", () => {
    expect(pickRecommendedRate(rates)?.objectId).toBe("ups");
    expect(pickRecommendedRate([...rates].reverse())?.objectId).toBe("ups");
  });

  it("does not boost a preferred carrier when its price is within one dollar", () => {
    const closeRates = [
      { objectId: "ups", provider: "UPS", service: "Ground Saver", amount: "7.25" },
      { objectId: "usps", provider: "USPS", service: "Ground Advantage", amount: "7.75" },
    ];
    expect(pickRecommendedRate(closeRates)?.objectId).toBe("ups");
    expect(sortRatesCheapestFirst(closeRates).map((rate) => rate.objectId)).toEqual(["ups", "usps"]);
  });
});
