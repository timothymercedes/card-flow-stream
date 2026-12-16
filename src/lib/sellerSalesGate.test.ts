import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { sellerSalesOpen } from "./sellerSalesGate.server";
import { PRODUCTION_BACKEND_REF } from "./teamTestEnvironment";

const APP = "https://rzrhubxriqfake.supabase.co";
describe("seller-sales lock", () => {
  it("real payments open only with the Owner's setting", () => {
    expect(sellerSalesOpen({ released: undefined, mode: "live", backendUrl: APP })).toBe(false);
    expect(sellerSalesOpen({ released: "TRUE", mode: "live", backendUrl: APP })).toBe(false);
    expect(sellerSalesOpen({ released: "true", mode: "live", backendUrl: APP })).toBe(true);
  });
  it("test payments open only on isolated data, whatever the setting says", () => {
    expect(sellerSalesOpen({ released: undefined, mode: "test", backendUrl: "http://127.0.0.1:8001" })).toBe(true);
    expect(sellerSalesOpen({ released: undefined, mode: "test", backendUrl: undefined })).toBe(false);
  });
  it("test payments stay closed on the app's own records (the main preview), even if the setting is on", () => {
    const ref = PRODUCTION_BACKEND_REF;
    expect(sellerSalesOpen({ released: undefined, mode: "test", backendUrl: `https://${ref}.supabase.co` })).toBe(false);
    expect(sellerSalesOpen({ released: "true", mode: "test", backendUrl: `https://${ref}.supabase.co` })).toBe(false);
  });
  it("an undeterminable payment mode is closed", () => {
    expect(sellerSalesOpen({ released: "true", mode: null, backendUrl: "http://127.0.0.1:8001" })).toBe(false);
  });
  it("every charging path uses this lock", () => {
    for (const f of ["src/lib/auctionCharge.functions.ts", "src/lib/createOffer.functions.ts", "src/lib/offers.functions.ts"]) {
      const s = readFileSync(f, "utf8");
      expect(s, f).toMatch(/sellerSalesOpenHere|assertSellerSalesOpenHere/);
      expect(s, f).not.toMatch(/liveSellerSalesOpen\(process\.env|assertLiveSellerSalesOpen\(process\.env/);
    }
  });
});
