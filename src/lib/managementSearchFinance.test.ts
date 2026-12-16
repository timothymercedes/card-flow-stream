import { beforeEach, describe, expect, it, vi } from "vitest";

// A stand-in database: every table read is recorded, and each query answers with the rows set for its table.
const state = vi.hoisted(() => ({ role: "owner", read: [] as string[], tables: {} as Record<string, unknown[]> }));
vi.mock("@/integrations/supabase/client.server", () => {
  const query = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "or", "not", "ilike", "order", "limit"]) q[m] = () => q;
    q["insert"] = async () => ({ error: null });
    q["then"] = (resolve: (v: unknown) => void) => resolve({ data: table === "user_roles" ? [{ role: state.role }] : state.tables[table] ?? [], error: null });
    return q;
  };
  return { supabaseAdmin: { from: (table: string) => { state.read.push(table); return query(table); } } };
});
import { managementSearch } from "./managementSearch.server";
import { maskReference, paymentReference } from "./managementShortcuts";

const ORDER = { id: "o1", order_number: "PB-1001", title: "Card", amount: 25, status: "paid", payment_status: "paid", stripe_payment_intent_id: "pi_3ABCDEFGHIJKLMNOP", stripe_charge_id: null };
const PAYOUT = { id: "11111111-1111-4111-8111-111111111111", user_id: "u1", amount_cents: 5000, status: "completed", requested_at: "2026-12-01T10:00:00Z", stripe_transfer_id: "tr_1ABCDEFGHIJKLMNOP" };

describe("Management search: payments and withdrawals", () => {
  beforeEach(() => { state.read = []; state.tables = { orders: [ORDER], payout_requests: [PAYOUT], profiles: [{ id: "u1", username: "seller1" }] }; });

  it("the Owner finds a payment by its provider reference and it opens that order", async () => {
    state.role = "owner";
    const r = await managementSearch("actor", "pi_3ABCDEFGHIJKLMNOP");
    const hit = r.hits.find((h) => h.kind === "transaction");
    expect(hit).toMatchObject({ to: "/admin", search: { tab: "lookup", q: "PB-1001" } });
    expect(hit!.detail).not.toContain("pi_3ABCDEFGHIJKLMNOP");
  });
  it("the Owner finds a withdrawal and it opens that exact withdrawal", async () => {
    state.role = "owner";
    const r = await managementSearch("actor", "tr_1ABCDEFGHIJKLMNOP");
    expect(r.hits.find((h) => h.kind === "withdrawal")).toMatchObject({ title: "Withdrawal · $50.00", to: "/admin/owner/withdrawals", search: { withdrawal: PAYOUT.id } });
  });
  it.each(["admin", "moderator", "support"])("%s never receives payments or withdrawals, and the withdrawal records are not even read", async (role) => {
    state.role = role;
    for (const words of ["pi_3ABCDEFGHIJKLMNOP", "tr_1ABCDEFGHIJKLMNOP", PAYOUT.id, "seller1"]) {
      const r = await managementSearch("actor", words);
      expect(r.hits.some((h) => h.kind === "transaction" || h.kind === "withdrawal")).toBe(false);
    }
    expect(state.read).not.toContain("payout_requests");
    expect(state.read).not.toContain("platform_revenue");
  });
  it("a ticket and a report open the exact record, not the general list", async () => {
    state.role = "owner";
    state.tables = { support_tickets: [{ id: "t1", subject: "Missing card", status: "open", priority: "high", category: "order" }], moderation_reports: [{ id: "r1", category: "spam", status: "open", severity: "low", description: "Missing card spam" }] };
    const r = await managementSearch("actor", "Missing card");
    expect(r.hits.find((h) => h.kind === "ticket")!.search).toEqual({ tab: "support", ticket: "t1" });
    expect(r.hits.find((h) => h.kind === "report")!.search).toEqual({ tab: "mod_reports", report: "r1" });
  });
  it("only real provider references are treated as one, and results never show a whole reference", () => {
    expect(paymentReference("pi_3ABCDEFGHIJKLMNOP")).toBe("pi_3ABCDEFGHIJKLMNOP");
    expect(paymentReference("pi_x,id.neq.0")).toBeNull();
    expect(paymentReference("hello")).toBeNull();
    expect(maskReference("pi_3ABCDEFGHIJKLMNOP")).toBe("pi_3AB…MNOP");
  });
});
