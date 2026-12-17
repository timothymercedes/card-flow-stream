export type TaxDecisionLine = { id: number; at: string; code: string | null; action: string; reason: string; orderRef: string | null; test: boolean; attempts: number };

/**
 * A retried payment records its tax decision again each time. For the Owner's list, the same decision for the same
 * order is shown once (the newest), with the number of attempts. Lines without an order reference are never merged.
 * Input is newest first; the permanent record itself is untouched.
 */
export function collapseTaxDecisions(rows: Omit<TaxDecisionLine, "attempts">[], limit = 50): TaxDecisionLine[] {
  const seen = new Map<string, TaxDecisionLine>(), out: TaxDecisionLine[] = [];
  for (const r of rows) {
    const key = r.orderRef ? [r.orderRef, r.code ?? "", r.action, r.reason, r.test ? "t" : "l"].join("|") : null;
    const first = key ? seen.get(key) : undefined;
    if (first) { first.attempts += 1; continue; }
    const line = { ...r, attempts: 1 };
    if (key) seen.set(key, line);
    out.push(line);
  }
  return out.slice(0, limit);
}
