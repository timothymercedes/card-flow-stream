import { afterEach, expect, it, vi } from "vitest";
vi.mock("@/lib/suppliers/tokenStore.server", () => ({ createSupabaseTokenStore: async () => undefined }));
import { createCJAdapterFromEnv } from "@/lib/suppliers/cjAdapter.server";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
it("isolated supplier ordering remains blocked even if its setting is accidentally enabled", async () => {
  vi.stubEnv("SUPABASE_URL", "https://isolatedtesting.supabase.co");
  vi.stubEnv("CJ_API_KEY", "fixture-only");
  vi.stubEnv("CJ_ORDERS_ENABLED", "true");
  const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
  // Even a caller that asks for automatic ordering and paying gets neither outside the app's own backend.
  const cj = await createCJAdapterFromEnv({ automation: { orders: true, payments: true } });
  await expect(cj.createOrder({ orderNumber: "PB-BZR-READONLY", shippingMethod: "CJPacket", recipient: { name: "Test", phone: "1", address: "Not sent", city: "Buffalo", province: "NY", zip: "14215", country: "United States", countryCode: "US" }, products: [{ vid: "fixture", quantity: 1 }] })).rejects.toMatchObject({ code: "blocked" });
  await expect(cj.cancelOrder("fixture")).rejects.toMatchObject({ code: "blocked" });
  await expect(cj.confirmOrder("fixture")).rejects.toMatchObject({ code: "blocked" });
  await expect(cj.generatePayment("fixture")).rejects.toMatchObject({ code: "blocked" });
  await expect(cj.payBalance("fixture", "fixture")).rejects.toMatchObject({ code: "blocked" });
  expect(fetch).not.toHaveBeenCalled();
});