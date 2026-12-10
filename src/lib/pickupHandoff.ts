// Local pickup handover: what the order screens show. Pure, shared by buyer and seller screens and the server.
import { isValidHandoffCode } from "./fulfillmentRules";

export type PickupInfo = { orderId: string; role: "buyer" | "seller"; code: string | null; pickedUpAt: string | null; lockedUntil: string | null };

export type PickupConfirmResult =
  | { ok: true; already: boolean }
  | { ok: false; unavailable: true }
  | { ok: false; unavailable: false; error: string };

/** Only digits, at most six, so a pasted "123 456" still works. */
export function cleanPickupCode(input: string): string { return input.replace(/\D/g, "").slice(0, 6); }

export function pickupCodeProblem(code: string): string | null {
  return isValidHandoffCode(code) ? null : "Enter the buyer's 6-digit pickup code.";
}

function minutesUntil(iso: string | null | undefined, nowMs: number): number {
  const ms = iso ? Date.parse(iso) - nowMs : 0;
  return Number.isFinite(ms) && ms > 0 ? Math.ceil(ms / 60000) : 1;
}

/** Turns the database's answer for a refused code into the words the seller sees. */
export function pickupRefusalMessage(r: { reason?: string | null; attempts_left?: number | null; locked_until?: string | null }, nowMs: number): string {
  if (r.reason === "locked") {
    const m = minutesUntil(r.locked_until, nowMs);
    return `Too many wrong codes. Try again in ${m} minute${m === 1 ? "" : "s"}.`;
  }
  const left = Number(r.attempts_left ?? 0);
  return left > 0 ? `That code doesn't match. ${left} ${left === 1 ? "try" : "tries"} left.` : "That code doesn't match.";
}
