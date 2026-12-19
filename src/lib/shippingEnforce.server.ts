// Server-side enforcement of PullBid Live shipping rules on unpaid orders.
// Recomputes combined shipping right before a charge so buyers always pay the
// rule-based amount (and never less than estimated postage), whatever the
// browser stored. Domestic only; international orders keep their carrier quote.
import { classifyShipItem, quoteShipping, resolveShipMode, resolveCardShip, resolveEnvelopeStiff, incrementalShippingCents, type ShipLine } from "./shippingRules";
import { isBulkLot } from "./bulkLots";

type Db = any;
type OrderLike = {
  id: string; amount: number | string; shipping_amount?: number | string | null; quantity?: number | null;
  listing_id?: string | null; stream_id?: string | null; created_at?: string | null; ship_country?: string | null;
  title?: string | null; buyer_id?: string; seller_id?: string;
};

const cents = (v: unknown) => Math.round(Number(v || 0) * 100);
const domestic = (c?: string | null) => !c || ["US", "USA", "UNITED STATES"].includes(c.toUpperCase().trim());

async function writeShipping(db: Db, o: OrderLike, newShipCents: number) {
  const merch = Math.max(0, cents(o.amount) - cents(o.shipping_amount));
  if (newShipCents === cents(o.shipping_amount)) return;
  const amount = (merch + newShipCents) / 100;
  const shipping_amount = newShipCents / 100;
  const { error } = await db.from("orders").update({ amount, shipping_amount }).eq("id", o.id).eq("payment_status", "awaiting_payment");
  if (error) throw new Error("Couldn't update shipping for this order");
  o.amount = amount; o.shipping_amount = shipping_amount;
}

/** Marketplace / PB Store checkout: one combined charge per seller package. */
export async function applyCombinedShipping(db: Db, orders: OrderLike[]): Promise<void> {
  const eligible = orders.filter((o) => o.listing_id && !o.stream_id);
  if (!eligible.length || !eligible.every((o) => domestic(o.ship_country))) return;
  const ids = [...new Set(eligible.map((o) => o.listing_id as string))];
  const { data: listings } = await db.from("listings")
    .select("id,title,category,department,product_details,weight_oz,length_in,width_in,height_in,shipping_price,channel").in("id", ids);
  const byId = new Map<string, any>((listings ?? []).map((l: any) => [l.id, l]));
  if (eligible.some((o) => !byId.has(o.listing_id as string) || byId.get(o.listing_id as string)?.channel === "bazaar")) return;

  const lines: ShipLine[] = eligible.map((o) => {
    const l = byId.get(o.listing_id as string);
    const kind = classifyShipItem({ category: l.category, department: l.department, title: l.title ?? o.title, gradingCompany: l.product_details?.grading_company ?? null, bulkLot: isBulkLot(l.product_details) });
    const parcel: Record<string, number> = {};
    if (Number(l.weight_oz) > 0) parcel["weightOz"] = Number(l.weight_oz);
    if (Number(l.length_in) > 0) parcel["lengthIn"] = Number(l.length_in);
    if (Number(l.width_in) > 0) parcel["widthIn"] = Number(l.width_in);
    if (Number(l.height_in) > 0) parcel["heightIn"] = Number(l.height_in);
    const flatCents = cents(l.shipping_price);
    const mode = resolveShipMode(l.product_details?.shipping_mode, flatCents);
    return { kind, quantity: Math.max(1, Number(o.quantity || 1)), valueCents: Math.max(0, cents(o.amount) - cents(o.shipping_amount)), parcel, mode, flatCents, cardShip: resolveCardShip(l.product_details?.card_shipping, l.product_details?.shipping_mode), envelopeStiff: resolveEnvelopeStiff(l.product_details?.envelope_stiff) };
  });
  const q = quoteShipping(lines);
  const sorted = [...eligible].sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")));
  for (const [i, o] of sorted.entries()) await writeShipping(db, o, i === 0 ? q.buyerCents : 0);
}

/** Live wins are charged one at a time: each pays only what it adds to the buyer's combined card package. */
export async function applyLiveCardShipping(db: Db, order: OrderLike): Promise<void> {
  if (!order.stream_id || !domestic(order.ship_country)) return;
  const { data: stream } = await db.from("live_streams").select("category").eq("id", order.stream_id).maybeSingle();
  const category = stream?.category ?? null;
  const kindOf = (t?: string | null) => classifyShipItem({ category, title: t ?? "" });
  if (kindOf(order.title) !== "single_card") return;
  const { data: prior } = await db.from("orders")
    .select("id,title,amount,shipping_amount,quantity")
    .eq("stream_id", order.stream_id).eq("buyer_id", order.buyer_id).eq("seller_id", order.seller_id)
    .eq("payment_status", "paid").neq("id", order.id);
  const rows: OrderLike[] = prior ?? [];
  if (rows.some((r) => kindOf(r.title) !== "single_card")) return;
  const line = (r: OrderLike): ShipLine => ({ kind: "single_card", quantity: Math.max(1, Number(r.quantity || 1)), valueCents: Math.max(0, cents(r.amount) - cents(r.shipping_amount)) });
  const total = quoteShipping([...rows.map(line), line(order)]).buyerCents;
  const already = rows.reduce((a, r) => a + cents(r.shipping_amount), 0);
  await writeShipping(db, order, incrementalShippingCents(total, already));
}
