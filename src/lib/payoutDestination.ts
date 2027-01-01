// Client-safe: turns a payment-provider account into the masked payout destination a seller may see.
// Only the bank name or card brand and the last four digits ever leave the server.
export type PayoutDestination = {
  kind: "bank" | "card" | null;
  name: string | null;
  last4: string | null;
  /** How the provider pays this account out: "manual" means only when the seller asks. */
  schedule: string | null;
  /** Whether the provider lists an instant method for this destination today. Informational; instant payouts are not offered. */
  instantListed: boolean;
  /** The provider says this account can be paid out. */
  payoutsEnabled: boolean;
};

export function describePayoutDestination(account: { external_accounts?: { data?: any[] } | null; settings?: { payouts?: { schedule?: { interval?: string | null } | null } | null } | null } | null | undefined): PayoutDestination {
  const all = account?.external_accounts?.data ?? [];
  const d = all.find((e) => e?.default_for_currency === true && e?.currency === "usd") ?? null;
  const last4 = typeof d?.last4 === "string" && /^[0-9]{4}$/.test(d.last4) ? d.last4 : null;
  return {
    kind: d ? (d.object === "card" ? "card" : "bank") : null,
    name: d ? String((d.object === "card" ? d.brand : d.bank_name) ?? "").slice(0, 60) || null : null,
    last4,
    schedule: account?.settings?.payouts?.schedule?.interval ?? null,
    instantListed: Array.isArray(d?.available_payout_methods) && d.available_payout_methods.includes("instant"),
    payoutsEnabled: (account as { payouts_enabled?: unknown } | null | undefined)?.payouts_enabled === true,
  };
}

/** "Chase ···· 4819 (bank account)". Null when nothing is on file. */
export function payoutDestinationLabel(d: Pick<PayoutDestination, "kind" | "name" | "last4"> | null | undefined): string | null {
  if (!d || !d.kind) return null;
  const what = d.kind === "card" ? "debit card" : "bank account";
  return `${d.name ?? (d.kind === "card" ? "Card" : "Bank")} ${d.last4 ? `···· ${d.last4}` : ""} (${what})`.replace(/\s+/g, " ").trim();
}

/** What the seller saw and confirmed: the kind of destination and its last four digits. Never a full number. */
export type ConfirmedDestination = { kind: "bank" | "card"; last4: string };
export type DestinationRead = { state: "none" } | { state: "unavailable" } | ({ state: "ok" } & PayoutDestination);

export const DESTINATION_MESSAGES = {
  none: "Add a bank account or debit card in Bank & Stripe Express before withdrawing. Nothing was requested.",
  unavailable: "Your payout destination could not be confirmed with the payment provider right now, so nothing was requested and no money moved. Try again in a moment, or open Bank & Stripe Express to check it.",
  notEnabled: "Your payout account is not ready to receive payouts yet. Open Bank & Stripe Express to finish its setup. Nothing was requested.",
  incomplete: "Your payout destination is missing its last four digits at the payment provider, so it could not be confirmed. Open Bank & Stripe Express to check it. Nothing was requested.",
  notConfirmed: "Confirm where the money goes before withdrawing. Refresh this page and try again. Nothing was requested.",
  changed: "Your payout destination changed after you confirmed it. Review the new destination and confirm again. Nothing was requested.",
} as const;

/** The destination a seller can be asked to confirm, or the sentence saying why there is none. Nothing is requested on a sentence. */
export function confirmableDestination(d: DestinationRead | null | undefined): { ok: true; destination: ConfirmedDestination; label: string } | { ok: false; message: string } {
  if (!d || d.state === "unavailable") return { ok: false, message: DESTINATION_MESSAGES.unavailable };
  if (d.state === "none" || !d.kind) return { ok: false, message: DESTINATION_MESSAGES.none };
  if (!d.payoutsEnabled) return { ok: false, message: DESTINATION_MESSAGES.notEnabled };
  if (!d.last4 || !/^[0-9]{4}$/.test(d.last4)) return { ok: false, message: DESTINATION_MESSAGES.incomplete };
  return { ok: true, destination: { kind: d.kind, last4: d.last4 }, label: payoutDestinationLabel(d) ?? "" };
}

/** Server side: the destination the seller confirmed must be the one on the seller's account now. Null when it is. */
export function destinationRequestProblem(confirmed: ConfirmedDestination | null | undefined, current: DestinationRead | null | undefined): string | null {
  if (!confirmed) return DESTINATION_MESSAGES.notConfirmed;
  const now = confirmableDestination(current);
  if (!now.ok) return now.message;
  return now.destination.kind === confirmed.kind && now.destination.last4 === confirmed.last4 ? null : DESTINATION_MESSAGES.changed;
}

/** At sending time: null when the destination about to be paid is the one confirmed for this withdrawal, else the hold reason. */
export function destinationSendProblem(confirmed: { account: string | null; kind: string | null; last4: string | null } | null, sending: { account: string; destination: string; last4: string | null }): "destination_not_confirmed" | "destination_changed_since_confirmation" | null {
  if (!confirmed || !confirmed.last4 || !confirmed.account) return "destination_not_confirmed";
  const kind = sending.destination.startsWith("card_") ? "card" : "bank";
  return confirmed.account === sending.account && confirmed.last4 === sending.last4 && confirmed.kind === kind ? null : "destination_changed_since_confirmation";
}
export const DESTINATION_CONFIRMED_ACTION = "withdrawal.destination_confirmed";
