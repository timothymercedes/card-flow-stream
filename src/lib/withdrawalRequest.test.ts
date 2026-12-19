import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), senderHere: vi.fn(), sendWithdrawal: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc: mocks.rpc } }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => {
  const builder = { middleware: () => builder, inputValidator: () => builder, handler: (f: unknown) => f };
  return builder;
} }));
vi.mock("./paymentClients.server", () => ({ currentPaymentMode: () => "test" }));
vi.mock("./withdrawalSender.server", () => ({ senderHere: mocks.senderHere, sendWithdrawal: mocks.sendWithdrawal }));
import { requestPayout } from "./payouts.functions";
// Seller-owed postage has its own tests (src/test/sellerPostage.test.ts); here it is a stand-in so these steps are checked alone.
vi.mock("@/lib/sellerPostage.server", () => ({ chargePackagePostage: async () => "skipped", sellerPostageRefunded: async () => undefined, collectSellerPostage: async () => 0 }));
vi.mock("./sellerPostage.server", () => ({ chargePackagePostage: async () => "skipped", sellerPostageRefunded: async () => undefined, collectSellerPostage: async () => 0 }));
const request = requestPayout as unknown as (input: { data: { amountCents: number; requestKey: string }; context: { userId: string } }) => Promise<{ payoutRequestId: string }>;
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });
describe("isolated seller requests automatically wake the existing sender", () => {
  it("uses the authenticated seller without any approval step", async () => {
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:8001");
    mocks.rpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: null, data: { id: "request-1" } });
    mocks.senderHere.mockResolvedValue({ mode: "test" });
    expect(await request({ data: { amountCents: 50, requestKey: "retry-key-1" }, context: { userId: "seller-1" } })).toEqual({ payoutRequestId: "request-1" });
    expect(mocks.rpc).toHaveBeenLastCalledWith("seller_request_withdrawal", { _seller: "seller-1", _amount_cents: 50, _key: "retry-key-1" });
    expect(mocks.sendWithdrawal).toHaveBeenCalledWith("request-1", "seller-1", { mode: "test" });
  });
  it("retains the accepted request if the provider cannot answer", async () => {
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:8001");
    mocks.rpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: null, data: { id: "request-2" } });
    mocks.senderHere.mockRejectedValue(new Error("unavailable"));
    expect(await request({ data: { amountCents: 50, requestKey: "retry-key-2" }, context: { userId: "seller-1" } })).toEqual({ payoutRequestId: "request-2" });
  });
});