import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ starts: [] as any[], userId: "caller" as string | null }));
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => {
  let validator: any; const b: any = { middleware: () => b, inputValidator: (v: any) => { validator = v; return b; }, handler: (fn: any) => async (input: any) => {
    if (!state.userId) throw new Error("Authentication required.");
    return fn({ data: validator(input.data), context: { userId: state.userId, claims: {}, supabase: { rpc: async () => ({ data: false, error: null }) } } });
  } }; return b;
} }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/bazaarCheckout.server", () => ({ startBazaarCheckout: async (input: any) => { state.starts.push(input); return { orderId: "fixture", clientSecret: "fixture" }; } }));
import { startBazaarCheckout } from "./bazaarCheckout.functions";
const data = { source: "cart" as const, items: [{ variantId: "11111111-1111-4111-8111-111111111111", quantity: 1 }], address: { name: "Fixture", line1: "Fixture", city: "Fixture", state: "NY", postalCode: "10001", country: "US" as const }, environment: "sandbox" as const };
beforeEach(() => { state.starts = []; state.userId = "caller"; vi.stubEnv("PUBLIC_APP_URL", "https://pullbidlive.com"); });
afterEach(() => vi.unstubAllEnvs());
describe("actual Bazaar checkout destination handoff, mocked engine only", () => {
  it("uses configured origin and derives user identity from verified context", async () => {
    await startBazaarCheckout({ data });
    expect(state.starts.length).toBe(1);
    expect(state.starts[0]?.returnOrigin).toBe("https://pullbidlive.com");
    expect(state.starts[0]?.userId).toBe("caller");
  });
  it("invalid server configuration refuses all supplier/payment work", async () => {
    vi.stubEnv("PUBLIC_APP_URL", "https://attacker.invalid");
    await expect(startBazaarCheckout({ data })).rejects.toThrow("Checkout destination is unavailable.");
    expect(state.starts.length).toBe(0);
  });
  it("preserves sandbox-only checkout and refuses anonymous use", async () => {
    const result = await startBazaarCheckout({ data: { ...data, environment: "live" } });
    expect("error" in result).toBe(true); expect(state.starts.length).toBe(0);
    state.userId = null;
    await expect(startBazaarCheckout({ data })).rejects.toThrow("Authentication required.");
  });
});