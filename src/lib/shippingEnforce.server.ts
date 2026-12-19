// Server-side enforcement of PullBid Live shipping rules on unpaid orders.
// Recomputes combined shipping right before a charge so buyers always pay the
// rule-based amount (and never less than estimated postage), whatever the
// browser stored. Domestic only; international orders keep their carrier quote.
import { classifyShipItem, methodSaysStiff, quoteShipping, resolveShipMode, resolveCardShip, resolveEnvelopeStiff, incrementalShippingCents, type ShipLine } from "./shippingRules";
import { isBulkLot } from "./bulkLots";
import { normalizeAssignments, normalizeProfiles, packageProfile, profileCheckoutDiscount, type CheckoutDiscount } from "./smartShipping";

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
  if (newShipCents === cents(o.shipping_amount)) return false;
  const amount = (merch + newShipCents) / 100;
  const shipping_amount = newShipCents / 100;
  const { error } = await db.from("orders").update({ amount, shipping_amount }).eq("id", o.id).eq("payment_status", "awaiting_payment");
  if (error) throw new Error("Couldn't update shipping for this order");
  o.amount = amount; o.shipping_amount = shipping_amount;
  return true;
}

/**
 * The seller's own shipping profile for this package, when it lowers the buyer's shipping. A profile that cannot be
 * read changes nothing: the buyer is charged the ordinary rule price, never a guessed discount.
 */
async function sellerProfileDiscount(db: Db, sellerIds: (string | undefined)[], departments: (string | null)[], baseCents: number, spendCents: number): Promise<CheckoutDiscount | null> {
  const sellerId = sellerIds[0];
  if (baseCents <= 0 || !sellerId || sellerIds.some((s) => s !== sellerId)) return null;
  try {
    const { data, error } = await db.from("seller_shipping_profiles").select("profiles,assignments").eq("seller_id", sellerId).maybeSingle();
    if (error || !data) return null;
    const profiles = normalizeProfiles(data.profiles);
    const profile = packageProfile(profiles, normalizeAssignments(data.assignments, profiles.map((p) => p.id)), departments);
    return profile ? profileCheckoutDiscount(profile, { baseCents, spendCents, nowMs: Date.now() }) : null;
  } catch (e) { console.error("[shipping] seller profile not applied", e instanceof Error ? e.message : e); return null; }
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
  // The seller's saved profile may lower the charge (free shipping, spending threshold, promotion): seller-funded.
  const discount = await sellerProfileDiscount(db, eligible.map((o) => o.seller_id), eligible.map((o) => byId.get(o.listing_id as string)?.department ?? null), q.buyerCents, q.valueCents);
  const buyerCents = discount ? discount.buyerCents : q.buyerCents;
  for (const [i, o] of sorted.entries()) {
    const changed = await writeShipping(db, o, i === 0 ? buyerCents : 0);
    // Kept on the order's history the first time it applies, so the Owner and the seller can see who paid for it.
    if (i === 0 && changed && discount) {
      try { await db.from("shipment_events").insert({ order_id: o.id, source: "shipping_profile_discount", message: `${discount.note}.`, raw: { profile_id: discount.profileId, kind: discount.kind, rule_cents: q.buyerCents, buyer_cents: discount.buyerCents, seller_funded_cents: discount.sellerFundedCents } }); }
      catch (e) { console.error("[shipping] profile discount not recorded", e instanceof Error ? e.message : e); }
    }
  }
  // The listing's own choice (free shipping, or a flat price below the postage) is the seller's to fund. Written once
  // per package so the postage bought later is charged to the right party and never guessed from a zero shipping line.
  const first = sorted[0];
  if (first && q.sellerAbsorbsCents > 0) {
    try {
      const { data: had } = await db.from("shipment_events").select("id").eq("order_id", first.id).eq("source", "shipping_seller_funded").limit(1);
      if (!(had ?? []).length) await db.from("shipment_events").insert({ order_id: first.id, source: "shipping_seller_funded", message: q.buyerCents === 0 ? "Free shipping offered by the seller: the seller pays the postage." : "The seller's own shipping price is below the postage: the seller pays the difference.", raw: { seller_funded_cents: q.sellerAbsorbsCents, free: q.buyerCents === 0, rule: q.rule } });
    } catch (e) { console.error("[shipping] seller-funded shipping not recorded", e instanceof Error ? e.message : e); }
  }
}

/** Live wins are charged one at a time: each pays only what it adds to the buyer's combined card package. */
export async function applyLiveCardShipping(db: Db, order: OrderLike): Promise<void> {
  if (!order.stream_id || !domestic(order.ship_country)) return;
  const { data: stream } = await db.from("live_streams").select("category,shipping_method").eq("id", order.stream_id).maybeSingle();
  const category = stream?.category ?? null;
  const kindOf = (t?: string | null) => classifyShipItem({ category, title: t ?? "" });
  if (kindOf(order.title) !== "single_card") return;
  const { data: prior } = await db.from("orders")
    .select("id,title,amount,shipping_amount,quantity,shipping_settings_snapshot")
    .eq("stream_id", order.stream_id).eq("buyer_id", order.buyer_id).eq("seller_id", order.seller_id)
    .eq("payment_status", "paid").neq("id", order.id);
  const rows: OrderLike[] = prior ?? [];
  if (rows.some((r) => kindOf(r.title) !== "single_card")) return;
  // The seller states a stiff envelope by the package chosen for the show; each win keeps the choice recorded when it
  // was won, so a later change never alters an earlier win. The surcharge is counted once for the whole envelope.
  const { data: own } = await db.from("orders").select("shipping_settings_snapshot").eq("id", order.id).maybeSingle();
  const recorded = (r: any) => r?.shipping_settings_snapshot?.shipping_method;
  const line = (r: OrderLike, method: unknown): ShipLine => ({ kind: "single_card", quantity: Math.max(1, Number(r.quantity || 1)), valueCents: Math.max(0, cents(r.amount) - cents(r.shipping_amount)), envelopeStiff: methodSaysStiff(method) });
  const total = quoteShipping([...rows.map((r) => line(r, recorded(r))), line(order, recorded(own) ?? stream?.shipping_method)]).buyerCents;
  const already = rows.reduce((a, r) => a + cents(r.shipping_amount), 0);
  await writeShipping(db, order, incrementalShippingCents(total, already));
}
