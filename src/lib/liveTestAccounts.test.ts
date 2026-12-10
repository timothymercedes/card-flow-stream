import { describe, expect, it, vi } from "vitest";
const read = vi.fn();
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: () => ({ select: () => ({ limit: read }) }) } }));
import { controlledSalesSettings } from "./liveTestAccounts.server";
import { liveSalesAccess } from "./paymentConfirmation";

const buyer = "11111111-1111-4111-8111-111111111111", seller = "22222222-2222-4222-8222-222222222222", other = "33333333-3333-4333-8333-333333333333";

describe("designated test accounts and the payment gate", () => {
  it("without the Owner's approval the list is not even read and every real payment stays closed", async () => {
    read.mockReset().mockResolvedValue({ data: [{ user_id: buyer }, { user_id: seller }], error: null });
    const s = await controlledSalesSettings({});
    expect(read).not.toHaveBeenCalled();
    expect(liveSalesAccess(s, { buyerId: buyer, sellerId: seller })).toBe("closed");
  });
  it("with approval, only a listed buyer paying a different listed seller is let through", async () => {
    read.mockReset().mockResolvedValue({ data: [{ user_id: buyer }, { user_id: seller }], error: null });
    const s = await controlledSalesSettings({ LIVE_CONTROLLED_TESTING_APPROVED: "true" });
    expect(liveSalesAccess(s, { buyerId: buyer, sellerId: seller })).toBe("controlled");
    expect(liveSalesAccess(s, { buyerId: other, sellerId: seller })).toBe("closed");
    expect(liveSalesAccess(s, { buyerId: buyer, sellerId: other })).toBe("closed");
    expect(liveSalesAccess(s, { buyerId: seller, sellerId: seller })).toBe("closed");
  });
  it("a list that cannot be read means closed", async () => {
    read.mockReset().mockResolvedValue({ data: null, error: { message: "down" } });
    const s = await controlledSalesSettings({ LIVE_CONTROLLED_TESTING_APPROVED: "true" });
    expect(liveSalesAccess(s, { buyerId: buyer, sellerId: seller })).toBe("closed");
  });
  it("the old list setting no longer opens anything", async () => {
    read.mockReset().mockResolvedValue({ data: [], error: null });
    const s = await controlledSalesSettings({ LIVE_CONTROLLED_TESTING_APPROVED: "true", LIVE_CONTROLLED_TEST_ACCOUNTS: `${buyer},${seller}` });
    expect(liveSalesAccess(s, { buyerId: buyer, sellerId: seller })).toBe("closed");
  });
});
