# PB Bazaar automatic supplier spending limits

Owner-approved Dec 26 2026. APPLIED LIVE as 0293; initial settings saved separately with Owner attribution and permanent history. Buying and paying remain off.

## Scope

Two new adjustable control values: maximum dollar price increase and minimum net profit percentage. The supplier payment decision enforces both percentage/amount increase limits and both net-profit percentage/amount floors. Revenue for margin is goods plus customer shipping, never sales tax. Supplier's exact combined goods/shipping charge, the confirmed Stripe charge fee, and the checkout's recorded other costs are deducted.

Two nullable private supplier-order cost fields and one service-only confirmation function bind actual payment fees to the order's payment. New checkout snapshots include other costs; historical orders without this breakdown go to exceptions instead of estimating. Confirmed costs and sufficient supplier funds are required before placing anything; funds are rechecked for the actual supplier charge before payment. Unknown funds fail closed. Existing stock recheck, pause checks, supplier idempotency and database uniqueness remain.

Owner dashboard has all six adjustable settings. Emergency pause sends its own honest fixed note, so no typing or staff code is required. Changes/resume still require the Owner's staff code. No new public reads or grants.

## Initial rules

$150 per order; $2,000 per rolling 24 hours; supplier increase at most 5% AND $2; net profit at least 10% AND $1. Settings were saved without changing any activation switch. `owner-limits.sql` is the local rehearsal data, not an application import.

## Evidence

`bash run.sh` builds the existing throwaway structure-only base and runs the original scenarios plus new boundaries and reversal: ALL 232 CHECKS PASSED on Dec 26 2026. It confirms the two replaced bodies against live hashes, preserves records during reversal, and proves defaults do not change legacy decisions before settings are applied. No shared data or provider is contacted by the rehearsal. Expected financial boundaries come from the Owner's instruction.

The live change's file is byte-identical to `schema.sql`. The added fields and spending function were checked after applying. App tests 83/83 passed across five focused files. Owner desktop 1280×1800 and phone 390×844 browser checks read all six settings exactly, demonstrated editable controls and reloaded the persisted 10% floor; no Save, Switch on, Pause, order or payment action was submitted. Independent review clean (0 critical/high). Evidence recorded in roadmap.md.

## Recovery

The original package's `../bazaar-auto-fulfillment/recovery.sql` covers the new six-rule Owner entry point too; it stops purchases and payments and keeps all records. Its undo grants the entry points back but switches nothing on. `rollback.sql` here restores the two prior function bodies and removes only the two new functions, leaving every value and record intact; it restores the older profit decision, so production recovery is preferred.

## Remaining live activation dependencies

Fund and verify the supplier's payment access; approve publication and activation of the scheduled worker; enable the supplier and master switches in the Owner controls. Shopify's current catalog-only connection cannot order/pay. No real automatic supplier order or payment is proven. The first genuine supplier payment requires separately authorized real testing; local tests do not prove CJ payment permission or deployed end-to-end fulfillment.
