/**
 * Offers on Vault items and on a whole eligible collection (pure, client-safe). The database decides every
 * outcome; this file checks an amount before it is sent, says which buttons a member has on their turn, and
 * turns the database's answer into a sentence. No Vault value, cost or total is ever part of an offer screen:
 * the only figures are the amounts the two members typed.
 */
import { OFFER_PAY_WINDOW_MINUTES } from "./acceptedOfferRelease";
import { OFFER_LENGTH_HOURS } from "./listingCounter";

export const VAULT_OFFER_MAX_CENTS = 100_000_000;
export const VAULT_OFFER_HOURS = OFFER_LENGTH_HOURS;
export type VaultOfferRole = "owner" | "buyer";
export type VaultOfferAction = "accept" | "decline" | "cancel" | "counter";

export type AmountCheck = { ok: true; cents: number } | { ok: false; message: string };
export function offerAmountCheck(input: string | number): AmountCheck {
  const text = String(input).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return { ok: false, message: "Enter an amount in dollars and cents, for example 45.00." };
  const cents = Math.round(Number(text) * 100);
  if (cents <= 0) return { ok: false, message: "Enter an amount above $0." };
  if (cents > VAULT_OFFER_MAX_CENTS) return { ok: false, message: "That amount is too high." };
  return { ok: true, cents };
}

/** A counter must move toward agreement: the owner asks above the offer, the buyer answers between the two. */
export function vaultCounterCheck(role: VaultOfferRole, amountCents: number, counterCents: number | null, input: string | number): AmountCheck {
  const a = offerAmountCheck(input);
  if (!a.ok) return a;
  const $ = (c: number) => `$${(c / 100).toFixed(2)}`;
  if (role === "owner") return a.cents > amountCents ? a : { ok: false, message: `A counteroffer must be higher than the offer of ${$(amountCents)}. To take that price, accept the offer instead.` };
  if (a.cents <= amountCents) return { ok: false, message: `Your new offer must be higher than your last offer of ${$(amountCents)}.` };
  if (counterCents != null && a.cents >= counterCents) return { ok: false, message: `Your new offer must be lower than the owner's price of ${$(counterCents)}. To take that price, accept it instead.` };
  return a;
}

export type VaultOfferState = "open" | "accepted" | "paid" | "declined" | "cancelled" | "expired";
export type VaultOfferRow = {
  id: string; kind: "item" | "whole"; role: VaultOfferRole; otherName: string | null; ownerId: string; items: string[];
  amountCents: number; counterCents: number | null; state: VaultOfferState; myTurn: boolean;
  expiresAt: string | null; payBy: string | null; windowHours: number; createdAt: string;
};

export function vaultOfferState(o: { status: string; expires_at?: string | null; paid_at?: string | null }, nowMs: number): VaultOfferState | null {
  const exp = Date.parse(o.expires_at ?? "");
  switch (o.status) {
    case "pending": case "countered": return Number.isFinite(exp) && exp <= nowMs ? "expired" : "open";
    case "accepted": return o.paid_at ? "paid" : "accepted";
    case "declined": return "declined";
    case "cancelled": return "cancelled";
    case "expired": return "expired";
    default: return null;
  }
}

/** The buttons a member has. Accepting and countering happen only on your own turn; walking away is always allowed. */
export function vaultOfferActions(r: Pick<VaultOfferRow, "role" | "state" | "myTurn" | "counterCents">): { accept: boolean; counter: boolean; decline: boolean; withdraw: boolean } {
  const open = r.state === "open";
  return {
    accept: open && r.myTurn && (r.role === "owner" || r.counterCents != null),
    counter: open && r.myTurn,
    decline: open && r.role === "owner",
    withdraw: open && r.role === "buyer",
  };
}

const REFUSED: Record<string, string> = {
  sign_in: "Please sign in again.", own_vault: "You cannot make an offer on your own Vault.", not_allowed: "This offer cannot be made. Nothing was changed.",
  bad_amount: "Enter a valid amount.", bad_duration: "Choose 1, 2, 6, 12 or 24 hours.", too_many: "You already have 10 open Vault offers. Wait for an answer or withdraw one first.",
  not_available: "This item is not open to offers right now.", use_listing: "This item is listed for sale. Make your offer on its listing.",
  already_offered: "You already have an open offer here.", whole_not_enabled: "This member is not accepting offers for their whole collection.",
  nothing_eligible: "There are no eligible items to make an offer on.", not_found: "This offer was not found.", closed: "This offer is no longer open. Nothing was changed.",
  expired: "This offer has expired. Nothing was changed.", not_your_turn: "It is the other member's turn to answer.", counter_must_be_higher: "A counteroffer must be higher than the offer.",
  counter_out_of_range: "Your new offer must be between your last offer and the owner's price.", nothing_to_accept: "There is no counteroffer to accept yet.",
};
export const VAULT_OFFERS_NOT_ON = "Vault offers are not switched on yet. Nothing was changed.";
export type VaultOfferResult = { ok: boolean; message: string; notInstalled?: boolean };
type Reply = { ok?: unknown; reason?: unknown; unavailable?: unknown } | null | undefined;

export function vaultOfferCreated(reply: Reply): VaultOfferResult {
  if (reply?.ok === true) return { ok: true, message: "Offer sent. You are charged nothing unless it is accepted and you pay at checkout." };
  return { ok: false, message: REFUSED[String(reply?.reason ?? "")] ?? "The offer could not be sent. Nothing was changed." };
}

export function vaultOfferAnswered(reply: Reply, action: VaultOfferAction, role: VaultOfferRole): VaultOfferResult {
  if (reply?.ok === true) {
    if (action === "accept") return { ok: true, message: role === "buyer" ? `Accepted. The items are held for you — please pay within ${OFFER_PAY_WINDOW_MINUTES} minutes.` : `Accepted. The items are held for the buyer, who has ${OFFER_PAY_WINDOW_MINUTES} minutes to pay.` };
    if (action === "counter") return { ok: true, message: role === "owner" ? "Counteroffer sent." : "New offer sent." };
    return { ok: true, message: role === "owner" ? "Offer declined." : "Offer withdrawn." };
  }
  if (reply?.reason === "items_changed") {
    const names = Array.isArray(reply.unavailable) ? reply.unavailable.filter((n): n is string => typeof n === "string").slice(0, 5) : [];
    return { ok: false, message: `Some items in this offer are no longer available${names.length ? `: ${names.join(", ")}` : ""}. Nothing was held and nobody was charged.` };
  }
  return { ok: false, message: REFUSED[String(reply?.reason ?? "")] ?? "That did not go through. Nothing was changed." };
}
