// Compares the card-processing amount recorded on orders with the fee Stripe actually took.
// Pure: no database, no Stripe. One charge can pay for several orders, so recorded amounts
// are summed per charge before comparing.

export const FEE_TOLERANCE_CENTS = 2;

export type FeeCheck =
  | { status: "unknown" }
  | { status: "match"; recordedCents: number; stripeCents: number }
  | {
      status: "drift";
      severity: "warning" | "info";
      recordedCents: number;
      stripeCents: number;
      /** Positive: Stripe took more than the orders recorded. */
      differenceCents: number;
    };

type FeeDetail = { type?: string | null; amount?: number | null };

/** Stripe's own fee on a charge, or null while Stripe has not settled it yet. */
export function stripeFeeCents(
  bt: { fee?: number | null; fee_details?: FeeDetail[] | null } | string | null | undefined,
): number | null {
  if (!bt || typeof bt === "string") return null;
  const own = (bt.fee_details ?? []).filter((d) => d?.type === "stripe_fee");
  if (own.length > 0) return own.reduce((s, d) => s + Math.round(Number(d.amount ?? 0)), 0);
  return typeof bt.fee === "number" && Number.isFinite(bt.fee) ? Math.round(bt.fee) : null;
}

/**
 * `recorded` holds one entry per order paid by the charge; null means that order kept no
 * processing figure. A charge with no figure at all, or not yet settled, is "unknown" and
 * is never reported as a difference.
 */
export function checkProcessingFee(
  recorded: Array<number | null | undefined>,
  stripeCents: number | null,
): FeeCheck {
  const known = recorded.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (stripeCents === null || known.length === 0) return { status: "unknown" };
  const recordedCents = known.reduce((s, v) => s + Math.round(v), 0);
  const differenceCents = stripeCents - recordedCents;
  if (Math.abs(differenceCents) <= FEE_TOLERANCE_CENTS) {
    return { status: "match", recordedCents, stripeCents };
  }
  return {
    status: "drift",
    severity: differenceCents > 0 ? "warning" : "info",
    recordedCents,
    stripeCents,
    differenceCents,
  };
}
