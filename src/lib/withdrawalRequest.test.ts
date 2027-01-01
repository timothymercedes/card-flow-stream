import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), senderHere: vi.fn(), sendWithdrawal: vi.fn(), readDestination: vi.fn(), recordConfirmed: vi.fn() }));
vi.mock("./payoutDestination.server", () => ({ readSellerPayoutDestination: mocks.readDestination, recordDestinationConfirmed: mocks.recordConfirmed }));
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
const request = requestPayout as unknown as (input: { data: { amountCents: number; requestKey: string; destination?: { kind: "bank" | "card"; last4: string } }; context: { userId: string } }) => Promise<{ payoutRequestId: string }>;
const chase = { state: "ok", kind: "bank", name: "Chase", last4: "6789", schedule: "manual", instantListed: false, payoutsEnabled: true, account: "acct_1" };
const confirmed = { kind: "bank" as const, last4: "6789" };
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });
describe("isolated seller requests automatically wake the existing sender", () => {
  it("uses the authenticated seller without any approval step", async () => {
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:8001");
    mocks.readDestination.mockResolvedValue(chase); mocks.recordConfirmed.mockResolvedValue(true);
    mocks.rpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: null, data: { id: "request-1" } });
    mocks.senderHere.mockResolvedValue({ mode: "test" });
    expect(await request({ data: { amountCents: 50, requestKey: "retry-key-1", destination: confirmed }, context: { userId: "seller-1" } })).toEqual({ payoutRequestId: "request-1" });
    expect(mocks.rpc).toHaveBeenLastCalledWith("seller_request_withdrawal", { _seller: "seller-1", _amount_cents: 50, _key: "retry-key-1" });
    expect(mocks.sendWithdrawal).toHaveBeenCalledWith("request-1", "seller-1", { mode: "test" });
  });
  it("retains the accepted request if the provider cannot answer", async () => {
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:8001");
    mocks.readDestination.mockResolvedValue(chase); mocks.recordConfirmed.mockResolvedValue(true);
    mocks.rpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: null, data: { id: "request-2" } });
    mocks.senderHere.mockRejectedValue(new Error("unavailable"));
    expect(await request({ data: { amountCents: 50, requestKey: "retry-key-2", destination: confirmed }, context: { userId: "seller-1" } })).toEqual({ payoutRequestId: "request-2" });
  });
});

import { DESTINATION_MESSAGES } from "./payoutDestination";
describe("a withdrawal is requested only for the destination the seller confirmed", () => {
  const ask = (destination?: { kind: "bank" | "card"; last4: string }) => request({ data: { amountCents: 50, requestKey: "11111111-1111-4111-8111-111111111111", ...(destination ? { destination } : {}) }, context: { userId: "seller-1" } });
  const nothingRequested = () => { expect(mocks.rpc).not.toHaveBeenCalled(); expect(mocks.sendWithdrawal).not.toHaveBeenCalled(); };
  it("records what was confirmed before the request and passes the same retry key", async () => {
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:8001");
    mocks.readDestination.mockResolvedValue(chase); mocks.recordConfirmed.mockResolvedValue(true);
    mocks.rpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: null, data: { id: "request-3" } });
    mocks.senderHere.mockResolvedValue(null);
    expect(await ask(confirmed)).toEqual({ payoutRequestId: "request-3" });
    expect(mocks.recordConfirmed).toHaveBeenCalledWith(expect.anything(), { sellerId: "seller-1", requestKey: "11111111-1111-4111-8111-111111111111", account: "acct_1", destination: confirmed, amountCents: 50, environment: "test" });
    expect(mocks.recordConfirmed.mock.invocationCallOrder[0]!).toBeLessThan(mocks.rpc.mock.invocationCallOrder[0]!);
    expect(mocks.rpc).toHaveBeenLastCalledWith("seller_request_withdrawal", { _seller: "seller-1", _amount_cents: 50, _key: "11111111-1111-4111-8111-111111111111" });
  });
  it("refuses, with nothing requested, when no destination was confirmed", async () => {
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:8001");
    mocks.readDestination.mockResolvedValue(chase);
    await expect(ask()).rejects.toThrow(DESTINATION_MESSAGES.notConfirmed);
    nothingRequested();
  });
  it("refuses when the provider cannot show the destination, and accepts the retry once it can", async () => {
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:8001");
    mocks.readDestination.mockResolvedValueOnce({ state: "unavailable" });
    await expect(ask(confirmed)).rejects.toThrow(DESTINATION_MESSAGES.unavailable);
    nothingRequested();
    mocks.readDestination.mockResolvedValue(chase); mocks.recordConfirmed.mockResolvedValue(true);
    mocks.rpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: null, data: { id: "request-4" } });
    mocks.senderHere.mockResolvedValue(null);
    expect(await ask(confirmed)).toEqual({ payoutRequestId: "request-4" });
  });
  it("refuses a destination that differs from the one on the account, a missing one, and one not enabled", async () => {
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:8001");
    mocks.readDestination.mockResolvedValue(chase);
    await expect(ask({ kind: "bank", last4: "0000" })).rejects.toThrow(DESTINATION_MESSAGES.changed);
    await expect(ask({ kind: "card", last4: "6789" })).rejects.toThrow(DESTINATION_MESSAGES.changed);
    mocks.readDestination.mockResolvedValue({ state: "none" });
    await expect(ask(confirmed)).rejects.toThrow(DESTINATION_MESSAGES.none);
    mocks.readDestination.mockResolvedValue({ ...chase, payoutsEnabled: false });
    await expect(ask(confirmed)).rejects.toThrow(DESTINATION_MESSAGES.notEnabled);
    nothingRequested();
  });
  it("refuses when the confirmation cannot be recorded", async () => {
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:8001");
    mocks.readDestination.mockResolvedValue(chase); mocks.recordConfirmed.mockResolvedValue(false);
    await expect(ask(confirmed)).rejects.toThrow(DESTINATION_MESSAGES.unavailable);
    nothingRequested();
  });
});
