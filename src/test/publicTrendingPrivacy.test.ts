import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ tables: [] as string[], privateReads: [] as string[], denied: false, quota: true, suspended: false, enforcementError: false }));
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => {
  const chain = { inputValidator: (_validator: unknown) => chain, handler: (fn: () => unknown) => fn };
  return chain;
} }));
vi.mock("@/lib/vaultPublic.server", () => ({ callerClient: () => ({ db: { from: (table: string) => {
  state.tables.push(table);
  const now = new Date(Date.now() - 1000).toISOString();
  const rows = table === "listings" ? [{ id: "listing", title: "Public item", price: 10, channel: "marketplace", seller_id: "seller" }]
    : table === "listing_bids" ? [{ listing_id: "listing", user_id: "bidder-a", created_at: now }, { listing_id: "listing", user_id: "bidder-b", created_at: now }]
    : [];
  const result = { data: rows, error: state.denied && table === "listing_bids" ? { message: "denied" } : null };
  const chain: Record<string, unknown> = { then: (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve) };
  for (const method of ["select", "in", "eq", "is", "gt", "not", "order", "limit", "gte"]) chain[method] = () => chain;
  return chain;
} } }) }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: (table: string) => {
  state.privateReads.push(table);
  const chain: Record<string, unknown> = { then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: state.suspended ? [{ user_id: "bidder-a", expires_at: null }] : [], error: state.enforcementError ? {} : null }).then(resolve) };
  for (const method of ["select", "in", "eq"]) chain[method] = () => chain;
  return chain;
} } }));
vi.mock("@tanstack/react-start/server", () => ({ getRequest: () => new Request("https://test.local", { headers: { "cf-connecting-ip": "127.0.0.1" } }) }));
vi.mock("@/lib/publicActionLimits.server", () => ({ claimPublicAction: async () => state.quota }));
import { getTrendingProducts } from "@/lib/discovery.functions";

beforeEach(() => { state.tables = []; state.privateReads = []; state.denied = false; state.quota = true; state.suspended = false; state.enforcementError = false; });
it("gives the same ranking whether or not a bidder is suspended, and never reads enforcement records", async () => {
  const open = await getTrendingProducts();
  state.suspended = true; state.enforcementError = true;
  expect(await getTrendingProducts()).toEqual(open);
  expect(state.privateReads).toEqual([]);
});
it("ranks genuine public bids without reading private saves, offers or purchases", async () => {
  const result = await getTrendingProducts();
  expect(result.ok).toBe(true);
  expect(result.items.map(item => item.id)).toEqual(["listing"]);
  expect(state.tables).toEqual(["listings", "listing_bids", "live_streams"]);
  expect(state.privateReads).toEqual([]);
  expect(result.items[0]).not.toHaveProperty("score");
  expect(JSON.stringify(result.items)).not.toMatch(/bidder-a|bidder-b|seller/);
});
it("withholds a ranking when the public bidding read fails, without a private fallback", async () => {
  state.denied = true;
  expect(await getTrendingProducts()).toEqual({ ok: false, items: [] });
  expect(state.privateReads).toEqual([]);
});
it("refuses exhausted public requests before catalog or private moderation reads", async () => {
  state.quota = false;
  expect(await getTrendingProducts()).toEqual({ ok: false, items: [] });
  expect(state.tables).toEqual([]); expect(state.privateReads).toEqual([]);
});
