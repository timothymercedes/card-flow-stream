import { beforeEach, describe, expect, it, vi } from "vitest";
const verify = vi.hoisted(() => vi.fn());
vi.mock("./easypost.server", () => ({ validateEasyPostAddress: verify }));
import { requireVerifiedDelivery, requireVerifiedOrderDelivery, saveVerifiedAddress } from "./addressCheck.server";

const address = { name: "Test Buyer", street: "123 Test St Apt 4", city: "Buffalo", state: "NY", zip: "14202", country: "US" };
const verified = { validation_results: { is_valid: true } };
function storage() {
  const update = vi.fn((payload: unknown) => { saved = payload; return chain; });
  let saved: unknown;
  const chain: any = { update, eq: vi.fn(() => chain), select: vi.fn(() => chain), single: vi.fn(async () => ({ data: saved, error: null })) };
  return { db: { from: vi.fn(() => chain), rpc: vi.fn(async () => ({})) }, chain, update };
}
beforeEach(() => { verify.mockReset(); });
describe("strict shipping address saves and payment checks", () => {
  it("saves only the caller's verified exact address and confirms the returned fields", async () => {
    verify.mockResolvedValue(verified);
    const f = storage();
    await expect(saveVerifiedAddress(f.db, "caller", address)).resolves.toMatchObject({ address_line1: address.street });
    expect(f.chain.eq).toHaveBeenCalledWith("id", "caller");
    expect(verify).toHaveBeenCalledWith({ name: address.name, street1: address.street, city: address.city, state: address.state, zip: address.zip, country: "US" });
  });
  it("refuses an unverified save on every attempt, including a second Save tap", async () => {
    verify.mockResolvedValue({ validation_results: { is_valid: false } });
    const f = storage();
    for (let n = 0; n < 2; n++) await expect(saveVerifiedAddress(f.db, "caller", address)).rejects.toThrow("could not verify");
    expect(f.update).not.toHaveBeenCalled();
  });
  it.each([null, { validation_results: {} }])("refuses an unavailable verification before writing (%j)", async result => {
    verify.mockResolvedValue(result);
    const f = storage();
    await expect(saveVerifiedAddress(f.db, "caller", address)).rejects.toThrow("unavailable");
    expect(f.update).not.toHaveBeenCalled();
  });
  it("refuses a provider outage before writing", async () => {
    verify.mockRejectedValue(new Error("offline"));
    const f = storage();
    await expect(saveVerifiedAddress(f.db, "caller", address)).rejects.toThrow("unavailable");
    expect(f.update).not.toHaveBeenCalled();
  });
  it("does not report success when the saved address differs", async () => {
    verify.mockResolvedValue(verified);
    const f = storage();
    f.chain.single.mockResolvedValue({ data: { address_line1: "another street" }, error: null });
    await expect(saveVerifiedAddress(f.db, "caller", address)).rejects.toThrow("could not be confirmed");
  });
  it("blocks incomplete addresses before a carrier request", async () => {
    await expect(requireVerifiedDelivery({ ...address, street: "" })).rejects.toThrow("complete shipping address");
    expect(verify).not.toHaveBeenCalled();
  });
  it("rechecks the order's street and apartment rather than a different saved address before paying", async () => {
    verify.mockResolvedValue(verified);
    await requireVerifiedOrderDelivery({ ship_address: address.street, ship_city: address.city, ship_state: "NY", ship_zip: address.zip, ship_country: "US" }, { address_line1: "456 Other St", address_city: "Albany", address_state: "NY", address_zip: "12207", address_country: "US" });
    expect(verify).toHaveBeenCalledWith(expect.objectContaining({ street1: address.street }));
  });
  it("blocks a legacy saved but unverified address before payment", async () => {
    verify.mockResolvedValue({ validation_results: { is_valid: false } });
    await expect(requireVerifiedOrderDelivery(null, { address_line1: address.street, address_city: address.city, address_state: address.state, address_zip: address.zip, address_country: "US" })).rejects.toThrow("could not verify");
  });
  it("retains existing international address rules rather than applying a US carrier test", async () => {
    await expect(requireVerifiedDelivery({ ...address, country: "GB", state: "" })).resolves.toBeUndefined();
    expect(verify).not.toHaveBeenCalled();
  });
});