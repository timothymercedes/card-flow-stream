/**
 * Giveaway redraws (owner rule, Dec 8 2026): a host may only ask, with one of these reasons and a written
 * explanation; the Owner or an Admin the Owner authorised decides, and the database draws the replacement.
 * The database enforces all of it; this list and the checks below only keep the form honest before sending.
 */
export const REDRAW_REASONS = [
  { code: "winner_ineligible", label: "Winner was not eligible to enter" },
  { code: "winner_unreachable", label: "Winner cannot be reached" },
  { code: "winner_declined", label: "Winner declined the prize" },
  { code: "duplicate_or_fake_account", label: "Duplicate or fake account" },
  { code: "rules_violation", label: "Winner broke the giveaway rules" },
  { code: "technical_error", label: "Technical error during the draw" },
] as const;

export type RedrawReasonCode = (typeof REDRAW_REASONS)[number]["code"];

export const REDRAW_DETAIL_MIN = 20;
export const REDRAW_DETAIL_MAX = 1000;
export const REDRAW_NOTE_MIN = 10;

export function redrawReasonLabel(code: string): string {
  return REDRAW_REASONS.find((r) => r.code === code)?.label ?? "Other";
}

/** Why a request cannot be sent yet, or null when it can. */
export function redrawRequestProblem(code: string, detail: string): string | null {
  if (!REDRAW_REASONS.some((r) => r.code === code)) return "Choose a reason";
  const text = detail.trim();
  if (text.length < REDRAW_DETAIL_MIN) return `Explain what happened in at least ${REDRAW_DETAIL_MIN} characters`;
  if (text.length > REDRAW_DETAIL_MAX) return `Keep the explanation under ${REDRAW_DETAIL_MAX} characters`;
  return null;
}

/** Why a decision cannot be sent yet, or null when it can. */
export function redrawDecisionProblem(note: string): string | null {
  return note.trim().length < REDRAW_NOTE_MIN ? `Add a decision note of at least ${REDRAW_NOTE_MIN} characters` : null;
}
