import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { ORDER_ADDRESS_FIELDS, ORDER_MEMBER_COLUMNS, ORDER_SERVER_ONLY_FIELDS, attachOrderAddresses, orderAddressOpenToSeller, sellerAddressNote } from "./orderAddresses";

const SELLER = "seller-1";
const BUYER = "buyer-1";
const ADDRESS = { ship_name: "Test Buyer", ship_address: "1 Test Street", ship_city: "Buffalo", ship_zip: "14201" };
const order = (id: string, status: string, payment_status: string) => ({ id, buyer_id: BUYER, seller_id: SELLER, status, payment_status });

/** A stand-in for the database client: `lookup` answers the address lookup, `direct` the old direct read. */
function client(lookup: (ids: string[]) => { data?: unknown; error?: { code: string } | null }, direct?: (ids: string[]) => unknown[]) {
  const calls = { lookup: 0, direct: 0 };
  return {
    calls,
    rpc: async (_name: string, args: { _order_ids: string[] }) => { calls.lookup++; const r = lookup(args._order_ids); return { data: r.data ?? null, error: r.error ?? null }; },
    from: () => ({ select: () => ({ in: async (_c: string, ids: string[]) => { calls.direct++; return { data: direct ? direct(ids) : [], error: direct ? null : { code: "42501" } }; } }) }),
  };
}

describe("which orders open the buyer's address to the seller", () => {
  it("opens it only for a paid order that is neither cancelled nor fully refunded", () => {
    for (const [status, pay] of [["pending", "paid"], ["shipped", "paid"], ["delivered", "paid"], ["shipped", "partial_refund"], ["delivered", "disputed"], ["delivered", "chargeback_lost"]] as const) {
      expect(orderAddressOpenToSeller({ status, payment_status: pay }), `${status}/${pay}`).toBe(true);
    }
  });
  it("keeps it closed for unpaid, failed, cancelled, refunded and unknown states", () => {
    for (const [status, pay] of [["pending", "awaiting_payment"], ["pending", "failed"], ["pending", "processing"], ["cancelled", "cancelled"], ["cancelled", "paid"], ["cancelled", "refunded"], ["pending", "refunded"], ["pending", "something_new"]] as const) {
      expect(orderAddressOpenToSeller({ status, payment_status: pay }), `${status}/${pay}`).toBe(false);
    }
    expect(orderAddressOpenToSeller({})).toBe(false);
  });
  it("tells the seller why an address is not shown", () => {
    expect(sellerAddressNote({ status: "pending", payment_status: "awaiting_payment" })).toMatch(/payment is confirmed/);
    expect(sellerAddressNote({ status: "cancelled", payment_status: "paid" })).toMatch(/cancelled or refunded/);
  });
  it("matches the rule written into the held database function", () => {
    const sql = readFileSync("release-candidates/security-order-addresses/apply-1-address-function.sql", "utf8");
    expect(sql).toContain("o.payment_status IN ('paid', 'partial_refund', 'disputed', 'chargeback', 'chargeback_lost')");
    expect(sql).toContain("coalesce(o.status, '') <> 'cancelled'");
    expect(sql).toContain("o.buyer_id = auth.uid()");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.order_addresses(uuid[]) FROM PUBLIC, anon");
  });
});

describe("attaching addresses to orders", () => {
  it("shows exactly what the database lookup returns and blanks every other order", async () => {
    const db = client((ids) => ({ data: ids.filter((id) => id === "paid").map((id) => ({ order_id: id, ...ADDRESS })) }));
    const out = await attachOrderAddresses(db, [order("paid", "pending", "paid"), order("unpaid", "pending", "awaiting_payment")], { id: SELLER });
    expect(out[0]).toMatchObject(ADDRESS);
    expect(out[1]).toMatchObject({ ship_name: null, ship_address: null, ship_city: null, ship_zip: null });
    expect(db.calls.direct).toBe(0);
  });
  it("shows no address when the lookup fails", async () => {
    const db = client(() => ({ error: { code: "42501" } }), () => [{ id: "paid", ...ADDRESS }]);
    const out = await attachOrderAddresses(db, [order("paid", "pending", "paid")], { id: SELLER });
    expect(out[0]?.ship_address).toBeNull();
    expect(db.calls.direct).toBe(0);
  });
  it("before the lookup is installed, applies the same rule to the old direct read", async () => {
    const rows = [order("paid", "pending", "paid"), order("unpaid", "pending", "awaiting_payment"), order("cancelled", "cancelled", "paid"), order("refunded", "pending", "refunded")];
    const direct = (ids: string[]) => ids.map((id) => ({ id, ...ADDRESS }));
    const seller = await attachOrderAddresses(client(() => ({ error: { code: "PGRST202" } }), direct), rows, { id: SELLER });
    expect(seller.map((o) => o.ship_address)).toEqual(["1 Test Street", null, null, null]);
    const buyer = await attachOrderAddresses(client(() => ({ error: { code: "PGRST202" } }), direct), rows, { id: BUYER });
    expect(buyer.every((o) => o.ship_address === "1 Test Street")).toBe(true);
    const staff = await attachOrderAddresses(client(() => ({ error: { code: "PGRST202" } }), direct), rows, { id: "admin-1", isStaff: true });
    expect(staff.every((o) => o.ship_address === "1 Test Street")).toBe(true);
  });
});

describe("member screens never read the address from orders directly", () => {
  const types = readFileSync("src/integrations/supabase/types.ts", "utf8");
  const start = types.indexOf("      orders: {\n        Row: {");
  const row = types.slice(start, types.indexOf("        }", start));
  // Values the database works out for a row (listed under ComputedFields) are not stored columns of the table.
  const computedBlock = types.slice(types.indexOf("ComputedFields", start), types.indexOf("Insert: {", start));
  const computed = new Set([...computedBlock.matchAll(/"(\w+)"/g)].map((m) => m[1] as string));
  const tableColumns = [...row.matchAll(/^ {10}(\w+)\??:/gm)].map((m) => m[1] as string).filter((c) => !computed.has(c));

  it("lists every orders column except the four address fields and the server-only columns", () => {
    expect(tableColumns.length).toBeGreaterThan(100);
    const hidden: readonly string[] = [...ORDER_ADDRESS_FIELDS, ...ORDER_SERVER_ONLY_FIELDS];
    const expected = tableColumns.filter((c) => !hidden.includes(c)).sort();
    expect(ORDER_SERVER_ONLY_FIELDS).toEqual(["label_purchase_started_at", "cancel_reason", "payment_attempt_at", "ship_address_revision", "label_cost_cents", "shipping_margin_cents"]);
    expect(ORDER_MEMBER_COLUMNS.split(",").sort()).toEqual(expected);
  });
  it("has no screen that selects whole orders or an address field", () => {
    const files: string[] = [];
    const walk = (dir: string) => { for (const name of readdirSync(dir)) { const p = join(dir, name); if (statSync(p).isDirectory()) { if (!p.startsWith(join("src", "routes", "api"))) walk(p); } else if (/\.tsx?$/.test(name)) files.push(p); } };
    walk(join("src", "routes")); walk(join("src", "components")); walk(join("src", "hooks"));
    const offenders: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/\.from\(["']orders["']\)\s*\.select\(\s*(["'`])([^"'`]*)\1/g)) {
        const cols = m[2] ?? "";
        if (cols.trim() === "*" || /\bship_(name|address|city|zip)\b/.test(cols)) offenders.push(`${file}: ${cols.slice(0, 60)}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
