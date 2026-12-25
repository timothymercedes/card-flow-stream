// Server-only: Marketplace counteroffers. Each step runs in the member's own session, so the database decides
// who may act; the browser only names the offer. When the counteroffer step is not installed the answer is
// "not switched on" and nothing else is attempted — there is no other way to counter.
import { OFFER_PAY_WINDOW_MINUTES } from "./acceptedOfferRelease";
import { marketplaceBuyerPlatformFeeCents } from "./feePolicy";
import { buyerAnswerResult, buyerCounterResult, buyerOfferState, COUNTER_NOT_ON, counterWindowHours, sellerCounterResult, type BuyerOfferRow, type CounterResult, type HistoryEntry, type OfferSummary } from "./listingCounter";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
const missing = (e: { code?: string } | null) => !!e && (e.code === "PGRST202" || e.code === "42883" || e.code === "PGRST205" || e.code === "42P01");
const toCents = (v: unknown) => { const n = Math.round(Number(v ?? 0) * 100); return Number.isFinite(n) && n > 0 ? n : 0; };

export async function counterAsSeller(db: Db, offerId: string, cents: number, hours: number): Promise<CounterResult> {
  const { data, error } = await db.rpc("seller_counter_listing_offer", { _offer_id: offerId, _amount: cents / 100, _hours: hours });
  if (missing(error)) return { ok: false, message: COUNTER_NOT_ON, notInstalled: true };
  if (error) return { ok: false, message: "The counteroffer could not be sent. Nothing was changed." };
  return sellerCounterResult(data);
}

export async function answerCounterAsBuyer(db: Db, offerId: string, agree: boolean, expectedCents: number | null): Promise<CounterResult> {
  const { data, error } = await db.rpc("buyer_answer_listing_counter", { _offer_id: offerId, _agree: agree, _expected_amount: expectedCents == null ? null : expectedCents / 100 });
  if (missing(error)) return { ok: false, message: COUNTER_NOT_ON, notInstalled: true };
  if (error) return { ok: false, message: "That did not go through. Nothing was changed and you were not charged." };
  return buyerAnswerResult(data, agree);
}

/** The buyer answers a seller's counter with a new price. The database checks the turn, the range and the item. */
export async function counterAsBuyer(db: Db, offerId: string, cents: number, hours: number): Promise<CounterResult> {
  const { data, error } = await db.rpc("buyer_counter_listing_offer", { _offer_id: offerId, _amount: cents / 100, _hours: hours });
  if (missing(error)) return { ok: false, message: "Answering with your own price is not switched on yet. You can accept or decline the seller's price.", notInstalled: true };
  if (error) return { ok: false, message: "Your new offer could not be sent. Nothing was changed." };
  return buyerCounterResult(data);
}


/** The signed-in buyer's own Marketplace offers. `db` is their session, so they can only ever read their own. */
export async function loadBuyerOffers(db: Db, buyerId: string, nowMs = Date.now()): Promise<{ rows: BuyerOfferRow[]; failed: boolean }> {
  const since = new Date(nowMs - 60 * 86_400_000).toISOString();
  const { data, error } = await db.from("offers").select("*").eq("buyer_id", buyerId).gte("created_at", since).order("created_at", { ascending: false }).limit(100);
  if (error) return { rows: [], failed: true };
  const offers = (data ?? []) as Array<{ id: string; listing_id: string; amount: unknown; counter_amount?: unknown; status: string; created_at: string; expires_at?: string | null }>;
  if (!offers.length) return { rows: [], failed: false };
  const accepted = offers.filter((o) => o.status === "accepted").map((o) => o.id);
  const [listed, paidOrders] = await Promise.all([
    db.from("listings").select("id,title,image_url,price,buy_now_price,closed_at,closed_by,closed_winner_id").in("id", [...new Set(offers.map((o) => o.listing_id))]),
    accepted.length ? db.from("orders").select("id,payment_status").in("id", accepted).eq("buyer_id", buyerId) : Promise.resolve({ data: [] }),
  ]);
  const listings = new Map<string, { id: string; title?: string | null; image_url?: string | null; price?: unknown; buy_now_price?: unknown; closed_at?: string | null; closed_by?: string | null; closed_winner_id?: string | null }>();
  for (const l of (listed.data ?? [])) listings.set(l.id, l);
  const paid = new Set<string>(((paidOrders.data ?? []) as Array<{ id: string; payment_status: string | null }>).filter((o) => o.payment_status === "paid").map((o) => o.id));
  const rows: BuyerOfferRow[] = [];
  for (const o of offers) {
    const state = buyerOfferState(o, paid.has(o.id), nowMs); if (!state) continue;
    const l = listings.get(o.listing_id);
    const heldForMe = state === "accepted" && l?.closed_by === "offer" && l.closed_winner_id === buyerId && !!l.closed_at;
    rows.push({ offerId: o.id, listingId: o.listing_id, title: l?.title ?? "Item", imageUrl: l?.image_url ?? null, state,
      offeredCents: toCents(o.amount), counterCents: o.status === "countered" ? toCents(o.counter_amount) || null : null,
      agreedCents: state === "accepted" || state === "paid" ? toCents(o.amount) : null, listedCents: toCents(l?.buy_now_price) || toCents(l?.price) || null,
      createdAt: o.created_at, expiresAt: o.expires_at ?? null,
      payBy: heldForMe ? new Date(Date.parse(l!.closed_at!) + OFFER_PAY_WINDOW_MINUTES * 60_000).toISOString() : null,
      windowHours: counterWindowHours(o.created_at, o.expires_at) });
  }
  return { rows, failed: false };
}

/** The permanent negotiation record of one offer; only its buyer and seller can read it. */
export async function loadOfferHistory(db: Db, offerId: string, kind: "listing" | "vault" = "listing"): Promise<{ available: boolean; entries: HistoryEntry[]; buyerId?: string; sellerId?: string }> {
  const { data, error } = await db.from("offer_history").select("id,event,by_role,amount_cents,previous_cents,created_at,buyer_id,seller_id").eq("offer_kind", kind).eq("offer_id", offerId).order("id", { ascending: true }).limit(100);
  if (error) return { available: false, entries: [] };
  const party = ((data ?? []) as Array<{ buyer_id?: string; seller_id?: string }>)[0];
  return { available: true, ...(party?.buyer_id && party.seller_id ? { buyerId: party.buyer_id, sellerId: party.seller_id } : {}), entries: ((data ?? []) as Array<{ id: number; event: string; by_role: string; amount_cents: number | null; previous_cents: number | null; created_at: string }>)
    .map((h) => ({ id: Number(h.id), event: h.event, byRole: h.by_role, amountCents: h.amount_cents == null ? null : Number(h.amount_cents), previousCents: h.previous_cents == null ? null : Number(h.previous_cents), at: h.created_at })) };
}

/**
 * What the buyer of an accepted offer will pay, from their own unpaid order (order id = offer id) and the same
 * tax and fee rules the cart uses. Nothing is stored; before the order exists the answer is "not ready".
 */
export async function loadAcceptedOfferSummary(db: Db, userId: string, offerId: string): Promise<OfferSummary> {
  const { data: o, error } = await db.from("orders").select("id,amount,shipping_amount").eq("id", offerId).eq("buyer_id", userId).maybeSingle();
  if (error || !o) return { ready: false };
  const { data: p } = await db.from("profiles").select("address_country,address_state,address_zip,address_line1,address_city").eq("id", userId).maybeSingle();
  const shippingCents = toCents(o.shipping_amount), itemCents = Math.max(0, toCents(o.amount) - shippingCents);
  const feeCents = marketplaceBuyerPlatformFeeCents(itemCents);
  // The tax service's answer for the saved delivery address; when it cannot answer, the amount is shown at payment, never guessed.
  let taxCents: number | null = null;
  if (p?.address_country) {
    try {
      const { quoteTax } = await import("./tax/taxProvider.server");
      const { taxAddress } = await import("./tax/taxAddress");
      taxCents = (await quoteTax({ preview: true, itemCents, shippingCents, ...taxAddress(null, p), orderRef: String(o.id) })).taxCents;
    } catch { taxCents = null; }
  }
  return { ready: true, itemCents, shippingCents, feeCents, taxCents, totalCents: itemCents + shippingCents + feeCents + (taxCents ?? 0) };
}
