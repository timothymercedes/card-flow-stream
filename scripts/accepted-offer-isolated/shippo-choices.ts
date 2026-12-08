// Isolated carrier-choice check for an accepted offer. Asks the carrier service for real rates for a made-up
// card order between two public business addresses; the app's database is never contacted and no label is bought.
//   bun scripts/accepted-offer-isolated/shippo-choices.ts
import { quoteBuyerDelivery, applySandboxBuyerDelivery } from "@/lib/buyerDelivery.server";
import { orderItemCents } from "@/lib/acceptedOfferOrder";

const buyerId = "00000000-0000-4000-8000-000000000001", sellerId = "00000000-0000-4000-8000-000000000002", orderId = "00000000-0000-4000-8000-000000000003";
const order = { id: orderId, buyer_id: buyerId, seller_id: sellerId, amount: 2.8, shipping_amount: 0.8, quantity: 1, listing_id: orderId, stream_id: null, status: "pending", payment_status: "awaiting_payment",
  ship_name: "Isolated Test Buyer", ship_address: "350 5th Ave", ship_city: "New York", ship_state: "NY", ship_zip: "10118", ship_country: "US", created_at: "2026-12-08" };
const listing = { id: orderId, title: "Dark Dugtrio", category: "Pokémon", department: "collectibles", channel: "marketplace", product_details: {}, shipping_price: 0 };
const seller = { id: sellerId, is_seller: true, seller_status: "approved", address_zip: "14202", address_line1: "1 Niagara Sq", address_city: "Buffalo", address_state: "NY", address_country: "US" };
const updates: unknown[] = [];
const db = { from: (table: string) => { let update = false;
  const chain: any = { select: () => chain, eq: () => chain, in: () => chain, maybeSingle: () => Promise.resolve({ data: seller, error: null }),
    update: (v: unknown) => { updates.push(v); update = true; return chain; },
    then: (resolve: (v: unknown) => void) => resolve({ data: update ? null : table === "orders" ? [order] : [listing], error: null }) };
  return chain; } };

const results: Array<[boolean, string]> = [];
const check = (ok: boolean, name: string) => { results.push([ok, name]); console.log(`${ok ? "PASS" : "FAIL"} ${name}`); };
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
const key = process.env["SHIPPO_API_KEY"] ?? "";
console.log("Carrier service account:", key.startsWith("shippo_test_") ? "test" : key.startsWith("shippo_live_") ? "live (rates only, no label bought)" : "unknown type");

const q = await quoteBuyerDelivery(db, buyerId, [orderId]);
for (const o of q.options) console.log(`  ${o.carrier ?? "Seller"} · ${o.service ?? "standard"} · ${o.days ? `${o.days} day(s)` : "no estimate"} · buyer pays ${usd(o.buyerCents)} · postage ${usd(o.postageCents)} · ${o.tracked ? "tracked" : "untracked"}`);
const standard = q.options[0]!, upgrades = q.options.slice(1);
check(standard.id === "standard" && standard.buyerCents === 80, "the seller's standard option is the $0.80 card rate");
check(upgrades.length > 0, `the carrier service returned ${upgrades.length} real tracked service(s) to choose from`);
check(upgrades.every((o) => o.tracked && !!o.carrier && !!o.service && o.postageCents > 0), "every upgrade names its carrier and service and is tracked");
check(upgrades.every((o) => o.buyerCents === standard.buyerCents + Math.max(0, o.postageCents - standard.postageCents)), "an upgrade costs the standard price plus only the extra postage");
check(upgrades.every((o) => o.buyerCents >= standard.buyerCents), "no choice is cheaper than the seller's standard shipping");
const pick = upgrades[0];
if (pick) {
  const rows = [{ ...order }];
  await applySandboxBuyerDelivery(db, buyerId, rows, { token: q.token, optionId: pick.id });
  check(orderItemCents(rows[0]!) === 200, `after choosing ${pick.carrier} ${pick.service}, the item is still the $2.00 offer`);
  check(Math.round(Number(rows[0]!.shipping_amount) * 100) === pick.buyerCents, `shipping becomes ${usd(pick.buyerCents)}, charged once`);
  check(updates.length === 1 && Object.keys(updates[0] as object).join() === "delivery_choice", "only the delivery choice is saved on the order in test mode; its price fields are not rewritten");
  let refused = false;
  try { await applySandboxBuyerDelivery(db, buyerId, [{ ...order }], { token: q.token + "x", optionId: pick.id }); } catch { refused = true; }
  check(refused, "a tampered price is refused");
  order.ship_zip = "90210"; refused = false;
  try { await applySandboxBuyerDelivery(db, buyerId, [{ ...order }], { token: q.token, optionId: pick.id }); } catch { refused = true; }
  check(refused, "a quote for one address cannot be used for another");
}
const failed = results.filter(([ok]) => !ok).length;
console.log(`${results.length - failed} of ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
