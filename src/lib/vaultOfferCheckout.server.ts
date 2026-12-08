// Server-only: the unpaid order behind an accepted Vault offer, the last check before it is charged, and giving
// the held items back (buyer cancel or the 30-minute window running out). The database rules for Vault offers
// decide everything; when they are not installed every function here answers "not switched on" and writes nothing.
import { VAULT_PAY_MESSAGES, vaultOfferPayable, vaultOfferShippingCents, vaultOrderAmounts, vaultOrderMatchesOffer, vaultOrderTitle, type CartVaultOffers, type VaultOfferLike } from "./vaultOfferCheckout";
import { closeOpenCheckouts, defaultStripes, type ReleaseStripe } from "./acceptedOfferRelease.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
const OFFER_COLS = "id,owner_id,buyer_id,status,amount_cents,payment_due_at,paid_at";
const missing = (e: { code?: string } | null) => !!e && ["PGRST202", "42883", "PGRST205", "42P01", "42703", "PGRST204"].includes(e.code ?? "");
const domestic = (c?: string | null) => !c || ["US", "USA", "UNITED STATES"].includes(c.toUpperCase().trim());

type Ensure = { error: string; needsAddress?: boolean; notInstalled?: boolean } | { orderId: string; alreadyPaid: boolean };

/** The buyer's one unpaid order for an accepted Vault offer, created at the agreed amount when missing. Order id = offer id, so two requests can never make two orders. */
export async function ensureVaultOfferOrder(admin: Db, userId: string, offerId: string, nowMs = Date.now()): Promise<Ensure> {
  const found = await admin.from("vault_offers").select(OFFER_COLS).eq("id", offerId).maybeSingle();
  if (missing(found.error)) return { error: VAULT_PAY_MESSAGES.notOn, notInstalled: true };
  if (found.error) return { error: "Your Vault offer could not be checked. Nothing was charged; please try again." };
  const offer = found.data as VaultOfferLike | null;
  const existing = await admin.from("orders").select("id,payment_status,amount,shipping_amount").eq("vault_offer_id", offerId).eq("buyer_id", userId).in("payment_status", ["awaiting_payment", "paid"]).limit(1).maybeSingle();
  if (missing(existing.error)) return { error: VAULT_PAY_MESSAGES.notOn, notInstalled: true };
  if (existing.data?.payment_status === "paid") return { orderId: existing.data.id as string, alreadyPaid: true };
  const check = vaultOfferPayable(offer, userId, nowMs);
  if (!check.ok) return { error: check.message };
  if (existing.data) {
    if (!vaultOrderMatchesOffer(existing.data, check.agreedCents)) return { error: VAULT_PAY_MESSAGES.mismatch };
    return { orderId: existing.data.id as string, alreadyPaid: false };
  }
  const { data: items } = await admin.from("vault_offer_items").select("card_id,card_name").eq("offer_id", offerId).order("card_name").limit(2000);
  const list = (items ?? []) as Array<{ card_id: string; card_name: string }>;
  if (!list.length) return { error: VAULT_PAY_MESSAGES.notAccepted };
  const { data: cards } = await admin.from("vault_cards").select("id,category,image_url,is_graded,grader").in("id", list.map((i) => i.card_id));
  type CardRow = { id: string; category?: string | null; image_url?: string | null; is_graded?: boolean | null; grader?: string | null };
  const byId = new Map<string, CardRow>(((cards ?? []) as CardRow[]).map((c) => [c.id, c]));
  const { data: p } = await admin.from("profiles").select("full_name,username,address_line1,address_city,address_state,address_zip,address_country").eq("id", userId).maybeSingle();
  if (!p?.address_line1 || !p?.address_city || !p?.address_zip) return { error: VAULT_PAY_MESSAGES.address, needsAddress: true };
  if (!domestic(p.address_country)) return { error: VAULT_PAY_MESSAGES.abroad };
  const shipping = vaultOfferShippingCents(list.map((i) => { const c = byId.get(i.card_id); return { name: i.card_name, category: c?.category ?? null, graded: c?.is_graded === true, grader: c?.grader ?? null }; }), check.agreedCents);
  const { error } = await admin.from("orders").insert({
    id: offer!.id, vault_offer_id: offer!.id, buyer_id: userId, seller_id: offer!.owner_id,
    title: vaultOrderTitle(list.map((i) => i.card_name)), item_image_url: byId.get(list[0]!.card_id)?.image_url ?? null,
    ...vaultOrderAmounts(check.agreedCents, shipping), quantity: list.length,
    status: "pending", payment_status: "awaiting_payment", idempotency_key: `vault_offer:${offer!.id}`,
    ship_name: p.full_name || p.username || "", ship_address: p.address_line1, ship_city: p.address_city,
    ship_state: p.address_state || "", ship_zip: p.address_zip, ship_country: p.address_country || "US",
  });
  if (error) {
    // Another request created it a moment ago: use that order. Anything else is the database refusing, and is final.
    const { data: same } = await admin.from("orders").select("id,payment_status,buyer_id,vault_offer_id").eq("id", offer!.id).maybeSingle();
    if (same?.buyer_id === userId && same.vault_offer_id === offer!.id && (same.payment_status === "awaiting_payment" || same.payment_status === "paid")) return { orderId: same.id as string, alreadyPaid: same.payment_status === "paid" };
    console.error("vault offer order refused", error);
    return { error: "This Vault offer can no longer be paid. You were not charged." };
  }
  return { orderId: offer!.id, alreadyPaid: false };
}

/** Puts every accepted, unpaid Vault offer into the buyer's cart at the agreed amount. */
export async function loadCartVaultOffers(admin: Db, userId: string, nowMs = Date.now()): Promise<CartVaultOffers> {
  const out: CartVaultOffers = { byOrderId: {}, needAddress: [] };
  const { data, error } = await admin.from("vault_offers").select(OFFER_COLS).eq("buyer_id", userId).eq("status", "accepted").is("paid_at", null).gt("payment_due_at", new Date(nowMs).toISOString()).limit(20);
  if (error || !data?.length) return out;
  for (const o of data as VaultOfferLike[]) {
    const made = await ensureVaultOfferOrder(admin, userId, o.id, nowMs);
    const agreedCents = Math.round(Number(o.amount_cents));
    if ("orderId" in made) {
      if (made.alreadyPaid) continue;
      const { count } = await admin.from("vault_offer_items").select("card_id", { count: "exact", head: true }).eq("offer_id", o.id);
      out.byOrderId[made.orderId] = { offerId: o.id, agreedCents, items: count ?? 1, payBy: o.payment_due_at };
    } else if (made.needsAddress) out.needAddress.push({ offerId: o.id, title: "Accepted Vault offer", agreedCents, payBy: o.payment_due_at });
  }
  return out;
}

/** Last check before a payment starts: a Vault offer order is charged exactly the agreed amount, only inside its payment time. */
export async function assertVaultOfferOrdersPayable(admin: Db, userId: string, orders: Array<{ id: string; listing_id?: string | null; stream_id?: string | null }>, nowMs = Date.now()): Promise<void> {
  const ids = orders.filter((o) => !o.listing_id && !o.stream_id).map((o) => o.id);
  if (!ids.length) return;
  const linked = await admin.from("orders").select("id,vault_offer_id,amount,shipping_amount").in("id", ids).not("vault_offer_id", "is", null);
  if (missing(linked.error)) return;                        // Vault offers are not installed, so no such order can exist
  if (linked.error) throw new Error("Your Vault offer could not be checked. Nothing was charged; please try again.");
  const rows = (linked.data ?? []) as Array<{ id: string; vault_offer_id: string; amount: number; shipping_amount: number | null }>;
  if (!rows.length) return;
  const { data: offers, error } = await admin.from("vault_offers").select(OFFER_COLS).in("id", rows.map((r) => r.vault_offer_id));
  if (error) throw new Error("Your Vault offer could not be checked. Nothing was charged; please try again.");
  for (const r of rows) {
    const check = vaultOfferPayable(((offers ?? []) as VaultOfferLike[]).find((o) => o.id === r.vault_offer_id) ?? null, userId, nowMs);
    if (!check.ok) throw new Error(check.message);
    if (!vaultOrderMatchesOffer(r, check.agreedCents)) throw new Error(VAULT_PAY_MESSAGES.mismatch);
  }
}

export type VaultRelease = { ok: true } | { ok: false; code: "not_found" | "not_yours" | "not_accepted" | "already_paid" | "payment_processing" | "payment_started" | "not_due" | "not_enabled" | "error" };
export const VAULT_RELEASE_MESSAGES: Record<Exclude<VaultRelease, { ok: true }>["code"], string> = {
  not_found: "This Vault offer was not found.", not_yours: "Only the buyer can cancel this offer.", not_accepted: "This Vault offer is not waiting for payment.",
  already_paid: "This Vault offer is already paid, so it cannot be cancelled here.", payment_processing: "A payment for this offer is being processed. Please wait for it to finish.",
  payment_started: "A payment page for this offer is still open. Close it and try again in a moment.", not_due: "The payment time for this offer has not ended yet.",
  not_enabled: VAULT_PAY_MESSAGES.notOn, error: "That did not go through. Nothing was changed.",
};

/** Gives the held items back. Every open payment page is closed with the payment provider first; a payment taken or on its way always stops the release. */
export async function releaseVaultOffer(admin: Db, p: { offerId: string; buyerId: string | null; reason: "cancelled" | "expired"; nowMs?: number }, stripes?: ReleaseStripe[]): Promise<VaultRelease> {
  const nowMs = p.nowMs ?? Date.now();
  const found = await admin.from("vault_offers").select(OFFER_COLS).eq("id", p.offerId).maybeSingle();
  if (missing(found.error)) return { ok: false, code: "not_enabled" };
  const offer = found.data as VaultOfferLike | null;
  if (!offer) return { ok: false, code: "not_found" };
  if (p.reason === "cancelled" && (!p.buyerId || offer.buyer_id !== p.buyerId)) return { ok: false, code: "not_yours" };
  if (offer.paid_at) return { ok: false, code: "already_paid" };
  if (offer.status !== "accepted") return { ok: false, code: "not_accepted" };
  const { data: orders, error: orderError } = await admin.from("orders").select("id,payment_status,stripe_payment_intent_id").eq("vault_offer_id", offer.id);
  if (orderError) return { ok: false, code: missing(orderError) ? "not_enabled" : "error" };
  const rows = (orders ?? []) as Array<{ id: string; payment_status: string; stripe_payment_intent_id: string | null }>;
  if (rows.some((o) => o.payment_status !== "awaiting_payment" && o.payment_status !== "failed")) return { ok: false, code: "already_paid" };
  const intents = [...new Set(rows.filter((o) => o.payment_status === "awaiting_payment").map((o) => o.stripe_payment_intent_id).filter((v): v is string => !!v))];
  if (intents.length > 1) return { ok: false, code: "payment_started" };
  try {
    for (const stripe of stripes ?? await defaultStripes()) {
      const closed = await closeOpenCheckouts(stripe, offer.buyer_id, rows.map((o) => o.id), intents, nowMs);
      if (!closed.ok) return { ok: false, code: closed.code };
    }
  } catch (e) { console.error("vault offer release: payment provider check failed", e); return { ok: false, code: "payment_started" }; }
  const { data, error } = await admin.rpc("release_vault_offer", { _offer_id: offer.id, _reason: p.reason, _buyer_id: p.buyerId, _expected_intent: intents[0] ?? null });
  if (missing(error)) return { ok: false, code: "not_enabled" };
  if (error) { console.error("vault offer release failed", error); return { ok: false, code: error.code === "42501" ? "not_yours" : "error" }; }
  if (data?.ok === true) return { ok: true };
  const reason = String(data?.reason ?? "");
  return { ok: false, code: reason === "already_paid" || reason === "payment_started" || reason === "not_due" || reason === "not_accepted" ? reason : "error" };
}

export type VaultExpirySweep = { enabled: boolean; released: number; unansweredClosed: number; kept: Record<string, number> };

/** Timed release: accepted Vault offers left unpaid give their items back; offers with a payment page open are closed with the provider first. */
export async function expireDueVaultOffers(admin: Db, opts: { nowMs?: number; stripes?: ReleaseStripe[] } = {}): Promise<VaultExpirySweep> {
  const out: VaultExpirySweep = { enabled: false, released: 0, unansweredClosed: 0, kept: {} };
  const { data, error } = await admin.rpc("expire_unpaid_vault_offers", { _limit: 50 });
  if (error) { if (!missing(error)) console.error("vault offer expiry failed", error); return out; }
  out.enabled = true; out.released = Number(data?.released ?? 0); out.unansweredClosed = Number(data?.unanswered_closed ?? 0);
  for (const id of (Array.isArray(data?.payment_in_progress) ? data.payment_in_progress : []) as string[]) {
    const r = await releaseVaultOffer(admin, { offerId: id, buyerId: null, reason: "expired", ...(opts.nowMs === undefined ? {} : { nowMs: opts.nowMs }) }, opts.stripes);
    if (r.ok) out.released++; else out.kept[r.code] = (out.kept[r.code] ?? 0) + 1;
  }
  return out;
}
