import { afterEach, describe, expect, it, vi } from "vitest";
import { claimPublicAction } from "@/lib/publicActionLimits.server";
afterEach(() => vi.unstubAllEnvs());
describe("public-action private atomic quota", () => {
 it("hashes identifiers, limits recovery independently, and fails closed when denied", async () => {
  vi.stubEnv("LOVABLE_API_KEY", "fixture-pepper"); const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
  expect(await claimPublicAction({rpc}, "reset-account", "user@example.invalid", 3)).toBe(true);
  expect(rpc).toHaveBeenCalledWith("claim_security_request", expect.objectContaining({ _key_hash: expect.stringMatching(/^[a-f0-9]{64}$/), _max: 3, _seconds: 3600 }));
  expect(JSON.stringify(rpc.mock.calls)).not.toContain("user@example.invalid");
  const accountKey = rpc.mock.calls[0]?.[1]._key_hash;
  await claimPublicAction({rpc}, "reset-source", "user@example.invalid", 20);
  expect(rpc.mock.calls[1]?.[1]._key_hash).not.toBe(accountKey);
  rpc.mockResolvedValue({ data: false, error: null });expect(await claimPublicAction({rpc}, "reset-account", "user@example.invalid", 3)).toBe(false);
  rpc.mockResolvedValue({ data: null, error: { message: "unavailable" } });expect(await claimPublicAction({rpc}, "reset-account", "user@example.invalid", 3)).toBe(false);
 });
 it("cannot proceed without the private hashing secret",async () => { vi.stubEnv("LOVABLE_API_KEY", ""); const rpc=vi.fn();expect(await claimPublicAction({rpc},"signup","ip",60)).toBe(false);expect(rpc).not.toHaveBeenCalled(); });
});
