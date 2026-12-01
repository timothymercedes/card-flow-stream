import { describe, expect, it, vi } from "vitest";
import { confirmEnvelopeReceived, markEnvelopeMailed } from "./envelopeRelease.server";

const db = (result: unknown) => ({ rpc: vi.fn().mockResolvedValue(result) }) as any;

describe("untracked envelope release calls", () => {
  it("records mailing for the signed-in seller only", async () => {
    const d = db({ data: { already: false, release_at: "2026-12-15T00:00:00Z" }, error: null });
    expect(await markEnvelopeMailed(d, "seller-1", "order-1")).toEqual({ ok: true, already: false, releaseAt: "2026-12-15T00:00:00Z" });
    expect(d.rpc).toHaveBeenCalledWith("mark_envelope_mailed", { _order_id: "order-1", _seller: "seller-1" });
  });
  it("confirms receipt for the signed-in buyer only", async () => {
    const d = db({ data: { already: false }, error: null });
    expect((await confirmEnvelopeReceived(d, "buyer-1", "order-1")).ok).toBe(true);
    expect(d.rpc).toHaveBeenCalledWith("confirm_envelope_received", { _order_id: "order-1", _buyer: "buyer-1" });
  });
  it("tells the seller that $20+ orders need tracking", async () => {
    const r = await markEnvelopeMailed(db({ data: null, error: { code: "P0001", message: "orders of $20 or more need tracked shipping" } }), "s", "o");
    expect(r).toEqual({ ok: false, unavailable: false, error: "Orders of $20 or more must ship with tracking." });
  });
  it("reports the rule as unavailable when the database does not have it yet", async () => {
    const r = await markEnvelopeMailed(db({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }), "s", "o");
    expect(r).toEqual({ ok: false, unavailable: true });
  });
});
