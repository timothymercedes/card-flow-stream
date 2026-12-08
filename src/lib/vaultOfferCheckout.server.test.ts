import { describe, expect, it, vi } from "vitest";

vi.mock("./acceptedOfferRelease.server", () => ({ closeOpenCheckouts: vi.fn(async () => ({ ok: true, closed: 0 })), defaultStripes: vi.fn(async () => []) }));
import { assertVaultOfferOrdersPayable, ensureVaultOfferOrder, expireDueVaultOffers, releaseVaultOffer } from "./vaultOfferCheckout.server";
import { VAULT_PAY_MESSAGES } from "./vaultOfferCheckout";

type Reply = { data?: unknown; error?: { code?: string } | null };
/** A stand-in database: each table answers with a fixed reply and every write and step call is recorded. */
function fakeDb(tables: Record<string, Reply>, rpc: Record<string, Reply> = {}) {
  const writes: Array<{ table: string; op: string }> = [], calls: string[] = [];
  const chain = (table: string) => {
    const reply = { data: null, error: null, ...(tables[table] ?? {}) };
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "is", "gt", "not", "order", "limit"]) q[m] = () => q;
    for (const op of ["insert", "update", "delete"]) q[op] = () => { writes.push({ table, op }); return q; };
    q["maybeSingle"] = async () => ({ ...reply, data: Array.isArray(reply.data) ? reply.data[0] ?? null : reply.data });
    q["then"] = (ok: (v: Reply) => unknown) => Promise.resolve(reply).then(ok);
    return q;
  };
  return { db: { from: chain, rpc: async (fn: string) => { calls.push(fn); return { data: null, error: null, ...(rpc[fn] ?? {}) }; } }, writes, calls };
}
const now = Date.parse("2026-12-08T21:00:00Z");
const buyer = "22222222-2222-2222-2222-222222222222", owner = "11111111-1111-1111-1111-111111111111";
const offer = { id: "o1", owner_id: owner, buyer_id: buyer, status: "accepted", amount_cents: 6000, payment_due_at: "2026-12-08T21:20:00Z", paid_at: null };
const NOT_INSTALLED = { error: { code: "PGRST205" } };

describe("Vault offer payment on the server", () => {
  it("answers 'not switched on' and writes nothing while Vault offers are not installed", async () => {
    const f = fakeDb({ vault_offers: NOT_INSTALLED });
    expect(await ensureVaultOfferOrder(f.db, buyer, "o1", now)).toMatchObject({ error: VAULT_PAY_MESSAGES.notOn, notInstalled: true });
    expect(await releaseVaultOffer(f.db, { offerId: "o1", buyerId: buyer, reason: "cancelled" }, [])).toEqual({ ok: false, code: "not_enabled" });
    expect((await expireDueVaultOffers(fakeDb({}, { expire_unpaid_vault_offers: { error: { code: "PGRST202" } } }).db)).enabled).toBe(false);
    expect(f.writes).toEqual([]);
  });
  it("never creates an order for someone who is not the buyer, or after the payment time", async () => {
    const stranger = fakeDb({ vault_offers: { data: offer }, orders: { data: null } });
    expect(await ensureVaultOfferOrder(stranger.db, owner, "o1", now)).toEqual({ error: VAULT_PAY_MESSAGES.notBuyer });
    const late = fakeDb({ vault_offers: { data: { ...offer, payment_due_at: "2026-12-08T20:59:00Z" } }, orders: { data: null } });
    expect(await ensureVaultOfferOrder(late.db, buyer, "o1", now)).toEqual({ error: VAULT_PAY_MESSAGES.expired });
    expect([...stranger.writes, ...late.writes]).toEqual([]);
  });
  it("asks for a shipping address before creating the order", async () => {
    const f = fakeDb({ vault_offers: { data: offer }, orders: { data: null }, vault_offer_items: { data: [{ card_id: "c1", card_name: "Charizard" }] }, vault_cards: { data: [] }, profiles: { data: { username: "b" } } });
    expect(await ensureVaultOfferOrder(f.db, buyer, "o1", now)).toEqual({ error: VAULT_PAY_MESSAGES.address, needsAddress: true });
    expect(f.writes).toEqual([]);
  });
  it("refuses checkout when the order is not exactly the agreed amount or the time has run out", async () => {
    const order = { id: "o1", listing_id: null, stream_id: null };
    const wrong = fakeDb({ orders: { data: [{ id: "o1", vault_offer_id: "o1", amount: 70.8, shipping_amount: 0.8 }] }, vault_offers: { data: [offer] } });
    await expect(assertVaultOfferOrdersPayable(wrong.db, buyer, [order], now)).rejects.toThrow(VAULT_PAY_MESSAGES.mismatch);
    const right = fakeDb({ orders: { data: [{ id: "o1", vault_offer_id: "o1", amount: 60.8, shipping_amount: 0.8 }] }, vault_offers: { data: [offer] } });
    await expect(assertVaultOfferOrdersPayable(right.db, buyer, [order], now)).resolves.toBeUndefined();
    await expect(assertVaultOfferOrdersPayable(right.db, buyer, [order], Date.parse("2026-12-08T21:20:00Z"))).rejects.toThrow(VAULT_PAY_MESSAGES.expired);
    await expect(assertVaultOfferOrdersPayable(right.db, owner, [order], now)).rejects.toThrow(VAULT_PAY_MESSAGES.notBuyer);
  });
  it("leaves ordinary orders alone", async () => {
    const f = fakeDb({ orders: { data: [] } });
    await expect(assertVaultOfferOrdersPayable(f.db, buyer, [{ id: "x", listing_id: "l1", stream_id: null }], now)).resolves.toBeUndefined();
  });
  it("never releases a paid offer, and only the buyer can cancel", async () => {
    const paid = fakeDb({ vault_offers: { data: offer }, orders: { data: [{ id: "o1", payment_status: "paid", stripe_payment_intent_id: "pi_1" }] } });
    expect(await releaseVaultOffer(paid.db, { offerId: "o1", buyerId: buyer, reason: "cancelled" }, [])).toEqual({ ok: false, code: "already_paid" });
    expect(await releaseVaultOffer(paid.db, { offerId: "o1", buyerId: owner, reason: "cancelled" }, [])).toEqual({ ok: false, code: "not_yours" });
    expect(paid.calls).toEqual([]);
    const open = fakeDb({ vault_offers: { data: offer }, orders: { data: [{ id: "o1", payment_status: "awaiting_payment", stripe_payment_intent_id: null }] } }, { release_vault_offer: { data: { ok: true } } });
    expect(await releaseVaultOffer(open.db, { offerId: "o1", buyerId: buyer, reason: "cancelled" }, [])).toEqual({ ok: true });
    expect(open.calls).toEqual(["release_vault_offer"]);
  });
});
