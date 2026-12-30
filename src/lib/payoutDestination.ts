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
  };
}

/** "Chase ···· 4819 (bank account)". Null when nothing is on file. */
export function payoutDestinationLabel(d: Pick<PayoutDestination, "kind" | "name" | "last4"> | null | undefined): string | null {
  if (!d || !d.kind) return null;
  const what = d.kind === "card" ? "debit card" : "bank account";
  return `${d.name ?? (d.kind === "card" ? "Card" : "Bank")} ${d.last4 ? `···· ${d.last4}` : ""} (${what})`.replace(/\s+/g, " ").trim();
}
