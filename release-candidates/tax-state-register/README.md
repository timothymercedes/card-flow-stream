# State-by-state tax register — PREPARED, NOT APPLIED (Dec 17 2026)

Owner approved preparing and testing this in isolation. Nothing here is imported by the app or applied to the live database.

## What the change adds (schema.sql)
- `tax_state_register`: one row for each of the 50 states, Washington D.C. and five territories (56). Status is one of
  registered, registration_required, no_obligation, no_sales_tax, unknown. Every row starts as **unknown**; no legal status is assumed.
- `tax_state_register_history`: every Owner change, before and after; cannot be edited or deleted.
- `tax_checkout_decisions`: every sale allowed without tax (with its reason) and every blocked payment.
- `owner_tax_register_set`: the only way to change a row; Owner only.
- `tax_checkout_decision`: the payment rule, server only. Registered → collect Stripe Tax's amount. Registration required → block.
  No obligation / no sales tax → sell without tax and record the reason. Unknown, a failed calculation, or the register and
  Stripe disagreeing → block.
- `owner_tax_nexus_progress`: 12-month paid sales, payment count and tax collected per jurisdiction against the Owner's thresholds
  (none / approaching / reached / threshold_not_set). Owner only.

It changes no existing table, row, policy or function.

## Rehearsal (run.sh, throwaway local database) — ALL PASS, see rehearsal-output.txt
Seed of 56; unknown blocks; only the Owner changes it (admin and signed-out refused); reasons and registration date required;
history locked; seven payment-rule cases; decision log; nexus alerts with full state names and lower case; admin reads nothing;
existing orders unchanged; rollback keeps every record.

## Not included yet (after approval)
- Wiring quoteTax to `tax_checkout_decision`, the Owner Tax Center screens for the register, Owner alerts, and Stripe registration sync.
- Threshold amounts and each state's status: the Owner and accountant enter them; none are invented here.
- Until statuses are entered every destination is blocked, the same as today for taxable states. Note: destinations Stripe
  currently answers with a real $0 (for example Oregon in the Dec 17 test) would also block until the Owner records them.
- The rehearsal uses a minimal stand-in for orders and roles, not the full structure snapshot.

## Undo
rollback.sql removes the three functions and keeps all tables and records.
