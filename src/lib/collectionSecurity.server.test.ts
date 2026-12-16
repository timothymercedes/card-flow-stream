import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ userId: "member" as string | null, calls: [] as string[], failListings: false }));
function callerQuery(table: string) {
  state.calls.push(table);
  const cards = [{ id: "card", user_id: "member", name: "Owned", category: "pokemon", tcg_set: "Fixture Set", tcg_number: "1", card_identity_id: "11111111-1111-4111-8111-111111111111", is_sold: false, is_demo: false }];
  // Fixture applies the production policy before exposing listing rows.
  const all = [
    { seller_id: "other", visibility: "public", auction_status: "active", tcg_set: "Fixture Set", tcg_number: "2", is_auction: false, is_demo: false, expires_at: "2099-01-01" },
    { seller_id: "other", visibility: "private", auction_status: "draft", tcg_set: "Fixture Set", tcg_number: "2", is_auction: false, is_demo: false, expires_at: "2099-01-01" },
    { seller_id: "member", visibility: "private", auction_status: "draft", tcg_set: "Fixture Set", tcg_number: "3", is_auction: false, is_demo: false, expires_at: "2099-01-01" },
  ];
  let rows: any[] = table === "vault_cards" ? cards : table === "card_sets" ? [{ category: "pokemon", set_name: "Fixture Set", total: 3 }]
    : table === "listings" ? all.filter((r) => r.seller_id === state.userId || (r.visibility === "public" && r.auction_status === "active")) : [];
  const q: any = {
    select: () => q, limit: () => q, or: () => q,
    eq: (key: string, value: unknown) => { rows = rows.filter((r) => r[key] === value); return q; },
    neq: (key: string, value: unknown) => { rows = rows.filter((r) => r[key] !== value); return q; },
    gt: (key: string, value: string) => { rows = rows.filter((r) => r[key] > value); return q; },
    in: (key: string, values: unknown[]) => { rows = rows.filter((r) => values.includes(r[key])); return q; },
    then: (resolve: any) => Promise.resolve({ data: rows, error: state.failListings && table === "listings" ? {} : null }).then(resolve),
  }; return q;
}
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => {
  const b: any = { middleware: () => b, inputValidator: () => b, handler: (fn: any) => async () => {
    if (!state.userId) throw new Error("Authentication required.");
    // The owner-only Vault function returns the caller's own Vault rows, exactly as the member's access rules would.
    const rpc = (name: string, args?: any) => {
      // The set checklist comes from the database's own-Vault-set rule, under the member's sign-in.
      if (name === "card_set_checklist") { state.calls.push(`checklist:${args?._set_name}`); return Promise.resolve({ data: [], error: null }); }
      if (name !== "my_vault_cards") throw new Error(`Unexpected function ${name}`); return callerQuery("vault_cards"); };
    return fn({ context: { userId: state.userId, supabase: { from: callerQuery, rpc } } });
  } }; return b;
} }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
// Only the staff-only card catalogs may be read with the server client; listings
// and vault rows must still go through the caller's own access rules.
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: (table: string) => {
  if (table === "card_sets") return callerQuery(table);
  throw new Error("Privileged listing access forbidden.");
} } }));
import { getMissingCardCenter } from "./collection.functions";
import { resetOwnVaultSource } from "./ownVault";
beforeEach(() => { resetOwnVaultSource(); state.userId = "member"; state.calls = []; state.failListings = false; });
describe("actual Missing Cards Center with caller RLS fixture", () => {
  it("returns real missing-card counts with no privileged client reads", async () => {
    const result = await getMissingCardCenter();
    const group = result.groups[0];
    expect(group?.knownTotal).toBe(3); expect(group?.ownedDistinct).toBe(1);
    expect(group?.missing.find((card: any) => card.number === "2")?.listingsCount).toBe(1);
    expect(group?.missing.find((card: any) => card.number === "3")?.listingsCount).toBe(1);
    expect(state.calls.includes("listings")).toBe(true);
    expect(state.calls).toContain("checklist:Fixture Set");
    expect(state.calls).not.toContain("card_identities");
  });
  it("denies anonymous entry before touching data", async () => {
    state.userId = null;
    await expect(getMissingCardCenter()).rejects.toThrow("Authentication required.");
    expect(state.calls.length).toBe(0);
  });
  it("refuses to present failed availability as zero counts", async () => {
    state.failListings = true;
    await expect(getMissingCardCenter()).rejects.toThrow("Availability is unavailable.");
  });
});