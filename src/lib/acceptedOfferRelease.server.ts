// Server-only: releasing an accepted Marketplace offer (buyer cancel, or the 3-hour window running out).
// Order of work: check the offer, close every open payment page with the payment provider, and only then let the
// database function release the listing. A payment that was taken, or is on its way, always stops the release.
import { offerOrdersSince, orderBelongsToOffer } from "./acceptedOfferOrder";
import {
  OFFER_PAY_WINDOW_MINUTES, OFFER_REMINDER_MINUTES, offerReminderDue, offerReminderLink, checkoutVerdict, intentBlocksRelease, parseExpiryStart, releaseFailureFromDb, sessionsForOrders,
  type CheckoutSessionLike, type ReleaseFailure, type ReleaseReason,
} from "./acceptedOfferRelease";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
/** The few payment-provider calls this needs, so tests can stand in for the provider. */
export type ReleaseStripe = {
  customers: { search(p: { query: string; limit: number }): Promise<{ data: Array<{ id: string }> }> };
  checkout: { sessions: {
    list(p: { customer: string; limit: number; created: { gte: number } }): Promise<{ data: CheckoutSessionLike[] }>;
    expire(id: string): Promise<CheckoutSessionLike>;
    retrieve(id: string): Promise<CheckoutSessionLike>;
  } };
  paymentIntents: { retrieve(id: string): Promise<{ status: string }> };
};
export type ReleaseResult = { ok: true; listingId: string; checkoutsClosed: number } | { ok: false; code: ReleaseFailure };

/** Payment accounts a checkout for this order could have been opened in. Preview only ever touches test payments. */
export async function defaultStripes(): Promise<ReleaseStripe[]> {
  const { checkoutStripes } = await import("./paymentClients.server");
  return checkoutStripes() as unknown as ReleaseStripe[];
}

/**
 * Closes every open payment page for these orders. Returns a block when a payment was taken or is being
 * processed, or when the provider could not confirm a page is closed: in every such case nothing is released.
 */
export async function closeOpenCheckouts(stripe: ReleaseStripe, buyerId: string, orderIds: string[], intentIds: string[], nowMs: number):
  Promise<{ ok: true; closed: number } | { ok: false; code: "already_paid" | "payment_processing" | "payment_started" }> {
  if (!/^[0-9a-f-]{36}$/i.test(buyerId)) return { ok: false, code: "payment_started" };
  for (const id of intentIds) {
    const block = intentBlocksRelease((await stripe.paymentIntents.retrieve(id)).status);
    if (block) return { ok: false, code: block === "paid" ? "already_paid" : "payment_processing" };
  }
  if (!orderIds.length) return { ok: true, closed: 0 };
  const customers = await stripe.customers.search({ query: `metadata['userId']:'${buyerId}'`, limit: 20 });
  let closed = 0;
  for (const c of customers.data) {
    // A payment page stays usable for at most 24 hours, so two days back covers every page that can still be paid.
    const listed = await stripe.checkout.sessions.list({ customer: c.id, limit: 100, created: { gte: Math.floor(nowMs / 1000) - 48 * 3600 } });
    const verdict = checkoutVerdict(sessionsForOrders(listed.data, orderIds));
    if (verdict.block) return { ok: false, code: verdict.block === "paid" ? "already_paid" : "payment_processing" };
    for (const id of verdict.toExpire) {
      try { await stripe.checkout.sessions.expire(id); closed++; }
      catch {
        // The page changed while we were closing it: look again and stop unless it is now closed.
        const again = checkoutVerdict([await stripe.checkout.sessions.retrieve(id)]);
        if (again.block) return { ok: false, code: again.block === "paid" ? "already_paid" : "payment_processing" };
        if (again.toExpire.length) return { ok: false, code: "payment_started" };
      }
    }
  }
  return { ok: true, closed };
}

const missingFunction = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === "PGRST202" || error.code === "42883");

/** Releases one accepted offer. `buyerId` is the verified signed-in buyer for a cancel, and null for the timed release. */
export async function releaseAcceptedOffer(admin: Db, p: { offerId: string; buyerId: string | null; reason: ReleaseReason; nowMs?: number }, stripes?: ReleaseStripe[]): Promise<ReleaseResult> {
  const nowMs = p.nowMs ?? Date.now();
  const { data: offer } = await admin.from("offers").select("id,buyer_id,status,listing_id,created_at").eq("id", p.offerId).maybeSingle();
  if (!offer) return { ok: false, code: "not_found" };
  if (p.reason === "buyer_cancelled" && (!p.buyerId || offer.buyer_id !== p.buyerId)) return { ok: false, code: "not_yours" };
  if (offer.status !== "accepted") return { ok: false, code: "not_accepted" };
  const { data: orders } = await admin.from("orders").select("id,payment_status,stripe_payment_intent_id")
    .eq("listing_id", offer.listing_id).eq("buyer_id", offer.buyer_id).gte("created_at", offerOrdersSince(offer.created_at));
  // Only orders made since this offer was sent are its own: an earlier purchase of another unit never blocks the release.
  const rows = (orders ?? []) as Array<{ id: string; payment_status: string; stripe_payment_intent_id: string | null }>;
  if (rows.some((o) => o.payment_status !== "awaiting_payment")) return { ok: false, code: "already_paid" };
  const intents = [...new Set(rows.map((o) => o.stripe_payment_intent_id).filter((v): v is string => !!v))];
  // One order per offer; more than one recorded payment means something unexpected, so nothing is released.
  if (intents.length > 1) return { ok: false, code: "payment_started" };
  let checkoutsClosed = 0;
  try {
    for (const stripe of stripes ?? await defaultStripes()) {
      const closed = await closeOpenCheckouts(stripe, offer.buyer_id, rows.map((o) => o.id), intents, nowMs);
      if (!closed.ok) return { ok: false, code: closed.code };
      checkoutsClosed += closed.closed;
    }
  } catch (e) {
    console.error("accepted offer release: payment provider check failed", e);
    return { ok: false, code: "payment_started" };
  }
  const { data, error } = await admin.rpc("release_accepted_offer", { _offer_id: offer.id, _buyer_id: p.buyerId, _reason: p.reason, _expected_intent: intents[0] ?? null });
  if (missingFunction(error)) return { ok: false, code: "not_enabled" };
  if (error) { console.error("accepted offer release failed", error); return { ok: false, code: error.code === "42501" ? "not_yours" : "error" }; }
  if (data?.ok !== true) return { ok: false, code: releaseFailureFromDb(data?.reason) };
  return { ok: true, listingId: String(data.listing_id ?? offer.listing_id), checkoutsClosed };
}

export type ExpirySweep = { enabled: boolean; checked: number; released: number; kept: Record<string, number> };

/**
 * The timed release: accepted offers left unpaid for 3 hours go back on sale.
 * Does nothing until the server setting ACCEPTED_OFFER_EXPIRY_FROM holds the switch-on time,
 * and never touches an offer accepted before that time.
 */
export async function expireDueAcceptedOffers(admin: Db, opts: { nowMs?: number; setting?: string | null; stripes?: ReleaseStripe[] } = {}): Promise<ExpirySweep> {
  const nowMs = opts.nowMs ?? Date.now();
  const start = parseExpiryStart(opts.setting === undefined ? process.env["ACCEPTED_OFFER_EXPIRY_FROM"] : opts.setting);
  const out: ExpirySweep = { enabled: start !== null, checked: 0, released: 0, kept: {} };
  if (start === null) return out;
  const due = new Date(nowMs - OFFER_PAY_WINDOW_MINUTES * 60_000).toISOString();
  // Checked every few minutes, so an unpaid offer never waits long; two days back keeps the list short.
  const from = new Date(Math.max(start, nowMs - 48 * 3600_000)).toISOString();
  const { data: listings } = await admin.from("listings").select("id,closed_winner_id,closed_at")
    .eq("closed_by", "offer").gte("closed_at", from).lte("closed_at", due).order("closed_at", { ascending: true }).limit(500);
  const held = ((listings ?? []) as Array<{ id: string; closed_winner_id: string | null }>).filter((l) => !!l.closed_winner_id);
  if (!held.length) return out;
  const ids = held.map((l) => l.id);
  const [{ data: paid }, { data: offers }] = await Promise.all([
    admin.from("orders").select("listing_id,buyer_id,created_at").in("listing_id", ids).neq("payment_status", "awaiting_payment"),
    admin.from("offers").select("id,listing_id,buyer_id,created_at").in("listing_id", ids).eq("status", "accepted").order("created_at", { ascending: false }),
  ]);
  for (const l of held) {
    // The newest accepted offer is the one holding the listing; only orders made since it was sent are its own.
    const offer = ((offers ?? []) as Array<{ id: string; listing_id: string; buyer_id: string; created_at: string }>).find((o) => o.listing_id === l.id && o.buyer_id === l.closed_winner_id);
    if (!offer) continue;
    if (((paid ?? []) as Array<{ listing_id: string; buyer_id: string; created_at: string }>).some((o) => o.listing_id === l.id && o.buyer_id === l.closed_winner_id && orderBelongsToOffer(o.created_at, offer.created_at))) continue;
    out.checked++;
    const r = await releaseAcceptedOffer(admin, { offerId: offer.id, buyerId: null, reason: "expired", nowMs }, opts.stripes);
    if (r.ok) out.released++;
    else {
      out.kept[r.code] = (out.kept[r.code] ?? 0) + 1;
      if (r.code === "not_enabled") break;
    }
  }
  return out;
}

export type ReminderSweep = { enabled: boolean; checked: number; reminded: number };

/**
 * The five-minute reminder: a buyer whose accepted offer is still unpaid with five minutes left is told once,
 * with a link to that exact offer. Same switch as the timed release, never for an offer accepted before it,
 * never for an order that is paid or no longer waiting, and a repeat run finds the earlier notice and stays silent.
 */
export async function remindUnpaidAcceptedOffers(admin: Db, opts: { nowMs?: number; setting?: string | null } = {}): Promise<ReminderSweep> {
  const nowMs = opts.nowMs ?? Date.now();
  const start = parseExpiryStart(opts.setting === undefined ? process.env["ACCEPTED_OFFER_EXPIRY_FROM"] : opts.setting);
  const out: ReminderSweep = { enabled: start !== null, checked: 0, reminded: 0 };
  if (start === null) return out;
  const oldest = new Date(Math.max(start, nowMs - OFFER_PAY_WINDOW_MINUTES * 60_000)).toISOString();
  const newest = new Date(nowMs - (OFFER_PAY_WINDOW_MINUTES - OFFER_REMINDER_MINUTES) * 60_000).toISOString();
  const { data: listings } = await admin.from("listings").select("id,title,closed_winner_id,closed_at")
    .eq("closed_by", "offer").gte("closed_at", oldest).lte("closed_at", newest).limit(200);
  const held = ((listings ?? []) as Array<{ id: string; title: string | null; closed_winner_id: string | null; closed_at: string }>)
    .filter((l) => !!l.closed_winner_id && offerReminderDue(Date.parse(l.closed_at), nowMs));
  if (!held.length) return out;
  const ids = held.map((l) => l.id);
  const [{ data: orders }, { data: offers }] = await Promise.all([
    admin.from("orders").select("listing_id,buyer_id,payment_status,created_at").in("listing_id", ids),
    admin.from("offers").select("id,listing_id,buyer_id,created_at").in("listing_id", ids).eq("status", "accepted").order("created_at", { ascending: false }),
  ]);
  for (const l of held) {
    const offer = ((offers ?? []) as Array<{ id: string; listing_id: string; buyer_id: string; created_at: string }>).find((o) => o.listing_id === l.id && o.buyer_id === l.closed_winner_id);
    if (!offer) continue;
    const mine = ((orders ?? []) as Array<{ listing_id: string; buyer_id: string; payment_status: string; created_at: string }>).filter((o) => o.listing_id === l.id && o.buyer_id === l.closed_winner_id && orderBelongsToOffer(o.created_at, offer.created_at));
    // Only an order that is still simply waiting for payment gets a reminder.
    if (!mine.length || mine.some((o) => o.payment_status !== "awaiting_payment")) continue;
    out.checked++;
    const link = offerReminderLink(offer.id);
    const { data: sent } = await admin.from("notifications").select("id").eq("user_id", offer.buyer_id).eq("link", link).limit(1);
    if (sent?.length) continue;
    const { error } = await admin.rpc("notify_user", { _user_id: offer.buyer_id, _type: "offer", _category: "bids",
      _body: `About 5 minutes left to pay for your accepted offer on "${l.title ?? "your item"}". After that it goes back on sale.`, _link: link });
    if (error) console.error("accepted offer reminder failed", error); else out.reminded++;
  }
  return out;
}
