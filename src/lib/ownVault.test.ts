import { beforeEach, describe, expect, it } from "vitest";
import { readOwnVault, resetOwnVaultSource } from "./ownVault";

function fakeDb(fn: { data: unknown; error: { code?: string } | null }) {
  const calls: string[] = [];
  const source = (name: string, result: { data: unknown; error: { code?: string } | null }) => ({
    select: (cols?: string) => { calls.push(`${name}:${cols}`); return Promise.resolve(result); },
  });
  return {
    calls,
    rpc: (name: string) => source(`fn ${name}`, fn),
    from: (table: string) => source(`table ${table}`, { data: [{ id: "direct" }], error: null }),
  };
}
const shape = (src: { select: (c?: string) => any }) => src.select("id,estimated_value");

describe("own Vault reads", () => {
  beforeEach(() => resetOwnVaultSource());

  it("uses the owner-only function when it exists", async () => {
    const db = fakeDb({ data: [{ id: "fn" }], error: null });
    expect((await readOwnVault(db, shape)).data).toEqual([{ id: "fn" }]);
    expect(db.calls).toEqual(["fn my_vault_cards:id,estimated_value"]);
  });

  it("falls back to the member's own rows only when the function is not installed, and remembers it", async () => {
    const db = fakeDb({ data: null, error: { code: "PGRST202" } });
    expect((await readOwnVault(db, shape)).data).toEqual([{ id: "direct" }]);
    await readOwnVault(db, shape);
    expect(db.calls).toEqual(["fn my_vault_cards:id,estimated_value", "table vault_cards:id,estimated_value", "table vault_cards:id,estimated_value"]);
  });

  it("never falls back on a real failure, so a refused read is not retried another way", async () => {
    const db = fakeDb({ data: null, error: { code: "42501" } });
    const r = await readOwnVault(db, shape);
    expect(r.error?.code).toBe("42501");
    expect(db.calls).toEqual(["fn my_vault_cards:id,estimated_value"]);
  });
});
