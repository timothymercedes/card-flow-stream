/** Rules behind the seller tax form and the owner's tax screen (pure). */
export type PaidOrderRow = { seller_id: string | null; amount: number | string | null; tax_cents: number | null; refunded_tax_cents: number | null; tax_state: string | null; tax_provider: string | null; paid_at: string | null };

/** The form saves only when all three are true; anything else, a missing value included, means closed. */
export function sellerTaxFormDecision(p: { released: string | undefined; storageReady: boolean; handOffReady: boolean }): { open: boolean; notice: string } {
  if (p.released !== "true") return { open: false, notice: "Tax forms are not open yet. You can check your details here, but nothing is saved." };
  if (!p.storageReady) return { open: false, notice: "Tax form records are not set up yet. Nothing is saved." };
  if (!p.handOffReady) return { open: false, notice: "Secure hand-off of tax ID numbers to the payment provider is not set up yet. Nothing is saved." };
  return { open: true, notice: "" };
}

/** Tax collected minus tax refunded, per ship-to state and engine. Tax is held for authorities, never earnings. */
export function summarizeTaxHeld(rows: readonly PaidOrderRow[]) {
  const by = new Map<string, { state: string; provider: string; orders: number; collectedCents: number; refundedCents: number }>();
  for (const r of rows) {
    const collected = Math.max(0, Math.round(Number(r.tax_cents ?? 0))), refunded = Math.max(0, Math.round(Number(r.refunded_tax_cents ?? 0)));
    if (collected === 0 && refunded === 0) continue;
    const state = (r.tax_state ?? "").trim().toUpperCase() || "Unknown", provider = r.tax_provider || "unknown";
    const k = `${state}|${provider}`;
    const row = by.get(k) ?? { state, provider, orders: 0, collectedCents: 0, refundedCents: 0 };
    row.orders++; row.collectedCents += collected; row.refundedCents += Math.min(refunded, collected);
    by.set(k, row);
  }
  const states = [...by.values()].map((r) => ({ ...r, heldCents: r.collectedCents - r.refundedCents })).sort((a, b) => b.heldCents - a.heldCents || a.state.localeCompare(b.state));
  return { states, totalHeldCents: states.reduce((n, r) => n + r.heldCents, 0), estimatedCents: states.filter((r) => r.provider !== "stripe_tax").reduce((n, r) => n + r.heldCents, 0) };
}
