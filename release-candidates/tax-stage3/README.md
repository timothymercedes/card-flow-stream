# Tax Stage 3 — review candidate (Dec 4 2026) — NOT wired into the app, NOT applied

Pure calculation rules only, kept outside application imports and migration folders.
Nothing here changes checkout, orders, balances, or the shared database.

- `destinationTax.ts` — the tax address is always the order's ship-to address (never the seller's or the
  account profile's); an order without a usable destination is refused rather than estimated. The rate is
  supplied by the caller (planned source: Stripe Tax in Test Mode), so no rate table lives here.
- `form1099k.ts` — per-seller calendar-year gross payment totals and transaction counts for 1099-K
  reporting. Gross is NOT reduced by fees, refunds or shipping (IRS box 1a definition). Thresholds are
  inputs; the default is the federal rule "more than $20,000 AND more than 200 transactions".
  State thresholds must be confirmed by the accountant before use.

Run: `bunx vitest run --config release-candidates/tax-stage3/vitest.config.ts`

Still required before any activation (each needs owner approval):
1. Live rate source wired in Stripe Test Mode and compared against these rules.
2. Seller tax identity collection (W-9/TIN) — none exists today; a 1099-K cannot be filed without it.
3. A reviewed database change to store the per-order jurisdiction breakdown.
