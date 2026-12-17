/** Plain-language reasons a seller's earnings on one order are held. Wording only: the database decides every hold. */
export type HoldInfo = { label: string; why: string; release: string; action: string | null };

const INFO: Record<string, HoldInfo> = {
  new_seller_screening: {
    label: "Extra review (new seller check)",
    why: "Your first five delivered orders get an added safety check, and this one was passed to the PullBid Live team for a manual look.",
    release: "When the review is finished. There is no fixed date.",
    action: null,
  },
  admin_hold: {
    label: "Held by PullBid review",
    why: "The PullBid Live team placed this hold while it reviews the order.",
    release: "When the review ends. There is no fixed date.",
    action: null,
  },
  active_dispute: {
    label: "Open dispute",
    why: "The buyer opened a dispute on this order, so its earnings wait for the decision.",
    release: "When the dispute is decided in your favor.",
    action: "Answer the dispute and add your evidence.",
  },
  fraud_flag: {
    label: "Under security review",
    why: "A security check is open on this order.",
    release: "When the check is cleared. There is no fixed date.",
    action: null,
  },
  delivery_investigation: {
    label: "Delivery investigation",
    why: "The carrier reported a delivery problem, a return or a lost parcel, or an insurance claim is open.",
    release: "When delivery is confirmed or the claim is settled.",
    action: null,
  },
  payout_hold: {
    label: "Payout on hold",
    why: "This order's earnings are on hold.",
    release: "When the hold is lifted. There is no fixed date.",
    action: null,
  },
};
const UNPAID: HoldInfo = {
  label: "Payment not complete",
  why: "The buyer's payment for this order is not complete.",
  release: "After the payment completes and the carrier confirms delivery.",
  action: null,
};

export function holdInfo(reason: string | null | undefined): HoldInfo {
  const key = reason ?? "";
  if (key.startsWith("payment_")) return UNPAID;
  return INFO[key] ?? INFO["payout_hold"]!;
}
