# Tax Stage 3 — review candidate (Dec 4 2026, updated Dec 5) — NOT applied, switch closed

Update Dec 5: the rule files and their tests moved to `src/lib/tax/stage3/` (run with the app tests). The
checkout tax engine, the seller tax form (`/seller/tax-form`) and the owner tax screen (`/admin/tax`) are
prepared in the held work behind `TAX_STAGE3_RELEASED` (not set). Current status and remaining steps:
`docs/production-approval-package.md`, section F. The file table below names the old locations.

Kept outside application imports and migration folders. Nothing here changes checkout, orders, balances
or the shared database.

| File | What |
|---|---|
| `destinationTax.ts` | tax address = ship-to only; integer-cent tax with lines that always add up |
| `stripeTaxRates.ts` | asks Stripe Tax for one order's tax at the ship-to address and returns per-jurisdiction lines; refuses answers whose lines do not add up or that belong to the other environment |
| `form1099k.ts` | per-seller calendar-year gross totals and counts; thresholds are inputs |
| `sellerTaxIdentity.ts` | W-9 style input rules; keeps only the last 4 digits of the tax ID |
| `migration.sql` / `rollback.sql` | storage: `order_tax_calculations`, `order_tax_lines`, `seller_tax_identities`, `seller_tax_identity_history`, three server-only routines |
| `checkoutTaxPlan.ts` | what checkout would charge and record: the provider's exact total, $0 with the recorded reason, or STOP — never a guessed or flat amount; tax is in the buyer's total and never in seller earnings |
| `form1099kExport.ts` | owner's yearly spreadsheet: totals per seller, last-4 only, formula-safe cells, and the list of sellers over a reporting line with no (or an unverified) tax form |
| `stage3.test.ts`, `stage3b.test.ts`, `stage3c.test.ts` | 34 rule tests — `bunx vitest run --config release-candidates/tax-stage3/vitest.config.ts` |
| `scripts/tax-stage3/run.sh` | 53 storage checks on a throwaway database incl. rollback (`storage_test_results.txt`) |
| `scripts/tax-stage3/stripe-test-mode-smoke.ts` | real Stripe Tax call in TEST MODE (`stripe_test_mode_smoke_results.txt`) |

## Stripe Test Mode result (Dec 4 2026)
Stripe Tax answered all four sample addresses (NY, CA, TX, OR) and every answer passed the rules, but the
tax was $0.00 with reason `not_collecting`: the Stripe test account has no tax registrations. Non-zero
rates cannot be shown until registrations are added in Stripe Test Mode. That was NOT done here because
PB Bazaar's test checkout already uses Stripe Tax and its totals would change.

## Needs the accountant
1. Which states PullBid Live must collect in as a marketplace facilitator, and from what date (nexus).
2. Whether shipping is taxable in each of those states.
3. The product tax code for each Marketplace department (cards/collectibles, vehicles, tools, …).
4. State 1099-K thresholds (several states are far below the federal one) and which year's federal
   threshold applies.
5. How long tax records must be kept, and what to do with tax already collected under the flat estimate.

## Needs Stripe (external provider)
1. Tax registrations for the confirmed states — first in Test Mode, later live (owner action in Stripe).
2. Stripe's 1099 tax-form product for Connect, if PullBid Live wants Stripe to collect/verify seller tax
   IDs and file 1099-K forms; `seller_tax_identities.provider_ref` is designed for that.
3. Tax-ID matching results come from Stripe, never from this app.

## Before any activation (each needs owner approval)
1. Apply `migration.sql` to the shared database.
2. Wire checkout (Test Mode first) to `quoteDestinationTax` + `record_order_tax_breakdown`, replacing the
   flat state estimate; Marketplace/Live only, PB Store and PB Bazaar unchanged.
3. Seller tax form screen + server routine that sends the full number to Stripe and stores the last 4.
4. 1099-K export for the owner.

## Tax: what is still missing (Dec 4 2026, end of hardening cycle)

### Development work — finished and tested, waiting only on approval to apply/wire
- Storage for tax breakdowns and seller tax identity (53 checks), destination rules, Stripe Tax adapter,
  checkout decision (`checkoutTaxPlan.ts`), 1099-K totals and owner export, tax-ID input rules.
- Stage 1 (tax never counted as earnings) is live; Stage 2 refund recovery is in
  `release-candidates/refund-reversal-first/`.

### Development work — still to do, each needs approval because it touches checkout or the shared database
1. Wire Marketplace/Live checkout to `planCheckoutTax` in Test Mode (replaces the flat state estimate).
2. Seller tax-form screen and the server routine that hands the full number to Stripe.
3. Owner screen for the 1099-K export and for tax held per state.
4. Acting on Stripe's signed "refund failed" notification (Stage 2).

### Decisions only the accountant can make (development cannot substitute)
The five items under "Needs the accountant" above: where to collect, whether shipping is taxable per
state, product tax codes per department, state 1099-K thresholds and the federal year, record retention
and treatment of tax already collected under the flat estimate.

### Stripe account requirements (owner actions in Stripe, not development)
The three items under "Needs Stripe" above. Until tax registrations exist in Test Mode, Stripe Tax answers
$0 "not collecting" for every address, so non-zero destination tax cannot be demonstrated end to end.
