import { describe, expect, it } from "vitest";
import { buyerFeeLineName, readBuyerFeeLabel, renameBuyerFeeLine } from "./buyerFeeLabel";

describe("buyer fee name (Owner rule, Dec 17 2026)", () => {
  it("stays \"Card processing\" unless the setting clearly says the approved alternative", () => {
    for (const v of [null, undefined, "", "service_fee", 1]) expect(readBuyerFeeLabel(v)).toBe("card_processing");
    expect(readBuyerFeeLabel("buyer_platform_fee")).toBe("buyer_platform_fee");
  });
  it("changes only the name of the processing line, never another line", () => {
    expect(buyerFeeLineName("card_processing")).toBe("Card processing fee");
    expect(buyerFeeLineName("card_processing", false)).toBe("Card processing");
    expect(buyerFeeLineName("buyer_platform_fee")).toBe("Buyer Platform Fee");
    expect(renameBuyerFeeLine("Card processing fee", "card_processing")).toBe("Card processing fee");
    expect(renameBuyerFeeLine("Card processing fee", "buyer_platform_fee")).toBe("Buyer Platform Fee");
    expect(renameBuyerFeeLine("Platform fee", "buyer_platform_fee")).toBe("Platform fee");
    expect(renameBuyerFeeLine("Sales tax", "buyer_platform_fee")).toBe("Sales tax");
  });
});
