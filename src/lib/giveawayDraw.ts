/**
 * Giveaway winners are drawn by the database (draw_giveaway_winner): one draw per giveaway, among the people
 * who actually entered. That function is part of a security patch awaiting approval, so the live database may
 * not have it yet; only in that one case does the host screen fall back to the earlier draw.
 */
export type DrawError = { code?: string; message?: string } | null;

/** True only when the database draw step is not installed (function not found). Any other failure is a real refusal. */
export function isMissingDrawFunction(error: DrawError): boolean {
  if (!error) return false;
  return error.code === "PGRST202" || error.code === "42883";
}
