/** Viewer tips: whole cents only, from $2 to $500. */
export const TIP_MIN_CENTS = 200;
export const TIP_MAX_CENTS = 50000;

/** Returns the refusal shown to the viewer, or null when the amount is allowed. */
export function tipAmountProblem(amountCents: unknown): string | null {
  if (typeof amountCents !== "number" || !Number.isFinite(amountCents) || amountCents < TIP_MIN_CENTS) return "Minimum tip is $2";
  if (amountCents > TIP_MAX_CENTS) return "Maximum tip is $500";
  if (!Number.isInteger(amountCents)) return "Tip amounts can't include fractions of a cent";
  return null;
}

/** Private shows accept tips only from an admitted co-host: on stage now, through an accepted invitation or request. */
export function privateShowTipAllowed(onStage: boolean, acceptedInvite: boolean, acceptedRequest: boolean): boolean {
  return onStage && (acceptedInvite || acceptedRequest);
}
