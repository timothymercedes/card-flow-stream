import { describe, expect, it } from "vitest";
import { postageEnvironment } from "@/lib/shippingShortfall.server";

// Sellers' shipping cost differences are read for the kind of postage really being bought. A leftover test key from the
// retired provider must never make real labels' records look like test records.
describe("postage environment", () => {
  const backend = { SUPABASE_URL: "https://yklpitgmqyclscnsswte.supabase.co" };
  it("is real when the released EasyPost production key is in use, whatever the retired key says", () => {
    expect(postageEnvironment({ ...backend, EASYPOST_API_KEY: "EZAK_x", EASYPOST_LIVE_RELEASED: "true", EASYPOST_TEST_API_KEY: "EZTK_x", SHIPPO_API_KEY: "shippo_test_x" })).toBe("production");
  });
  it("is test while real postage is not released", () => {
    expect(postageEnvironment({ ...backend, EASYPOST_API_KEY: "EZAK_x", EASYPOST_TEST_API_KEY: "EZTK_x", SHIPPO_API_KEY: "shippo_live_x" })).toBe("test");
  });
  it("falls back to the retired key only when EasyPost is not set up, then to real", () => {
    expect(postageEnvironment({ SHIPPO_API_KEY: "shippo_test_x" })).toBe("test");
    expect(postageEnvironment({})).toBe("production");
  });
});

describe("real postage key", () => {
  it("is never used by the running app away from the published site", async () => {
    const { easyPostKey } = await import("@/lib/easypost.server");
    const keep = { ...process.env };
    Object.assign(process.env, { SUPABASE_URL: "https://yklpitgmqyclscnsswte.supabase.co", EASYPOST_API_KEY: "EZAK_x", EASYPOST_LIVE_RELEASED: "true", EASYPOST_TEST_API_KEY: "EZTK_x" });
    try {
      expect(easyPostKey(process.env, () => false)?.mode).toBe("test");
      expect(easyPostKey(process.env, () => true)?.mode).toBe("production");
      // No request in progress (as here) is never the published site.
      expect(easyPostKey(process.env)?.mode).toBe("test");
    } finally { for (const k of ["SUPABASE_URL", "EASYPOST_API_KEY", "EASYPOST_LIVE_RELEASED", "EASYPOST_TEST_API_KEY"]) { if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k]; } }
  });
});
