/**
 * Paying for an accepted Vault offer (pure, client-safe). The buyer pays through ONE ordinary unpaid order:
 * its item part is exactly the agreed amount, shipping follows the same package rules as every Marketplace
 * order, and tax, fees, receipts, refunds and disputes are the existing ones. Nothing here charges anyone.
 */
import { classifyShipItem, quoteShipping, type ShipLine } from "./shippingRules";

export type VaultOfferLike = { id: string; owner_id: string; buyer_id: string; status: string; amount_cents: number | string; payment_due_at: string | null; paid_at: string | null };
export type VaultItemLike = { name: string; category?: string | null; grader?: string | null; graded?: boolean | null };

export const VAULT_PAY_MESSAGES = {
  notFound: "This Vault offer was not found.",
  notBuyer: "Only the buyer can pay for this Vault offer.",
  notAccepted: "This Vault offer is not waiting for payment.",
  paid: "This Vault offer is already paid.",
  expired: "This accepted Vault offer was not paid within 30 minutes, so it has expired. You were not charged.",
  tooLow: "The agreed amount is too low to pay by card.",
  notOn: "Paying for Vault offers is not switched on yet. Nothing was charged.",
  address: "Add your shipping address in Settings before paying.",
  abroad: "Vault offers can only be shipped within the United States for now. Nothing was charged.",
  mismatch: "This order does not match your accepted Vault offer. Nothing was charged; reopen your cart and try again.",
} as const;

/** May this member pay this offer now? */
export function vaultOfferPayable(offer: VaultOfferLike | null, callerId: string, nowMs: number): { ok: true; agreedCents: number } | { ok: false; message: string } {
  if (!offer) return { ok: false, message: VAULT_PAY_MESSAGES.notFound };
  if (offer.buyer_id !== callerId) return { ok: false, message: VAULT_PAY_MESSAGES.notBuyer };
  if (offer.paid_at) return { ok: false, message: VAULT_PAY_MESSAGES.paid };
  if (offer.status !== "accepted") return { ok: false, message: VAULT_PAY_MESSAGES.notAccepted };
  const due = Date.parse(offer.payment_due_at ?? "");
  if (!Number.isFinite(due) || due <= nowMs) return { ok: false, message: VAULT_PAY_MESSAGES.expired };
  const agreedCents = Math.round(Number(offer.amount_cents));
  if (!Number.isInteger(agreedCents) || agreedCents < 50) return { ok: false, message: VAULT_PAY_MESSAGES.tooLow };
  return { ok: true, agreedCents };
}

/** One package for everything in the offer, priced by the standard rules; the agreed amount is spread over the items only to choose envelope or tracked mailer. */
export function vaultOfferShippingCents(items: VaultItemLike[], agreedCents: number): number {
  if (!items.length) return 0;
  const each = Math.floor(agreedCents / items.length);
  const lines: ShipLine[] = items.map((it, i) => ({
    kind: classifyShipItem({ category: it.category ?? null, title: it.name, gradingCompany: it.graded ? it.grader ?? "graded" : null }),
    quantity: 1, valueCents: i === 0 ? agreedCents - each * (items.length - 1) : each,
  }));
  return Math.max(0, Math.round(quoteShipping(lines).buyerCents));
}

/** What the order stores: amount = agreed + shipping, so the item part is always exactly the agreed amount. */
export function vaultOrderAmounts(agreedCents: number, shippingCents: number): { amount: number; shipping_amount: number } {
  const ship = Math.max(0, Math.round(shippingCents));
  return { amount: (agreedCents + ship) / 100, shipping_amount: ship / 100 };
}

export function vaultOrderMatchesOffer(order: { amount: number | string; shipping_amount?: number | string | null }, agreedCents: number): boolean {
  return Math.round(Number(order.amount) * 100) - Math.round(Number(order.shipping_amount || 0) * 100) === agreedCents;
}

export function vaultOrderTitle(names: string[]): string {
  if (names.length <= 1) return (names[0] ?? "Vault item").slice(0, 200);
  return `Vault collection — ${names.length} items (${names.slice(0, 3).join(", ")}${names.length > 3 ? ", …" : ""})`.slice(0, 200);
}

export type CartVaultOffers = { byOrderId: Record<string, { offerId: string; agreedCents: number; items: number; payBy: string | null }>; needAddress: Array<{ offerId: string; title: string; agreedCents: number; payBy: string | null }> };
