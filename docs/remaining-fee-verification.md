# Final isolated Marketplace accounting verification

**Draft:** Phase 2 isolated verification — `drft_01m7e3jp24ezeraac7q5w2p809`  
**Date:** November 28, 2026  
**Result:** Accounting blocker corrected; 235 standard tests and 9 targeted isolated integration tests passed.

## Exact original failure and category determination

- `public.platform_revenue.kind` uses `public.platform_revenue_kind`.
- The enum originally contained 11 categories, but not `shipping_margin`.
- `assert_platform_revenue_traceable()` includes `shipping_margin` in its order-required category list. PostgreSQL cast that literal to the enum when executing the trigger, causing **22P02: invalid input value for enum platform_revenue_kind: "shipping_margin"**, even for valid commission/tax inserts.
- `run_financial_reconciliation()` independently checks for a `shipping_margin` ledger entry after an order's shipping label is purchased. Existing administration labels also name this category. This is evidence of an intended existing category—not an alias for `shipping_adjustment_fee` or a new fee policy.
- Existing shipping reporting separately calculates charged shipping minus label costs and then adds shipping adjustments. No shipping revenue was fabricated at payment time; label-purchase accounting is not implemented or redesigned by this correction.
- The former webhook marked orders paid and recorded an event before accounting completed, ignored returned ledger RPC errors, and skipped duplicate deliveries. This could strand an already-paid order with missing commission/tax accounting.

## Correction applied in this draft only

1. Restored `shipping_margin` additively. All 11 original enum labels and their ordering remain intact; `shipping_margin` is the twelfth label. The existing traceability trigger is byte-for-byte unchanged.
2. Added service-only `fulfill_marketplace_payment_atomic`. Order ownership, eligibility, payment-intent association and cent-exact charged total are validated before fulfillment.
3. Required commission, sales-tax and applicable existing international-fee ledger posts, the paid transition and event completion marker commit in one transaction. A failed posting returns HTTP 500 and rolls the entire transaction back, leaving the same signed event safe to retry.
4. Payment-intent locking, ordered order locks and payment/order/category ledger keys serialize concurrent replays and prevent duplicate posting across different event IDs for the same payment.
5. Existing event-keyed ledger rows are recognized. A previously marked-paid order with a processed-event marker and partial accounting can be repaired without a second paid transition or duplicate commission.
6. Kept the normal sandbox/no-write safeguards unchanged. Live/auction, tips/promotions and retail payment paths are not moved into the Marketplace atomic operation.

Recorded isolated migrations: `0020_marketplace_atomic_payment_accounting` and `0021_marketplace_atomic_accounting_alias_resolution`. The second corrects a name collision discovered in testing of the first. Both were applied only to this draft. They would reach the app only if this draft were accepted; **the draft has not been accepted**.

## Actual targeted results — 9/9 passed

| Check | Observed result |
|---|---|
| Restored category / existing record | `shipping_margin` is accepted as an enum value; insertion without an order still fails with the existing traceability requirement. A preexisting 7-cent adjustment fixture remains unchanged throughout verification. |
| Sandbox safeguard and forgery | Actual local sandbox webhook returns test acknowledgement with no order change; signed verifier rejects forged signature and actual local HTTP endpoint returns **400**. |
| First signed event | Correct temporary order becomes paid; exactly **one** paid audit transition, **one** processed event, commission **100 cents** and tax **144 cents**, each posted exactly once. Separate control order unchanged. |
| Duplicate / concurrent delivery | Two simultaneous same-event replays and a separate event ID for the same intent all return duplicate acknowledgement. Same paid timestamp, order row and ledger rows; no additional order or fee entries. |
| Real failed ledger INSERT / recovery | A deliberately colliding fixture tax key causes PostgreSQL **23505** at the ledger INSERT and HTTP **500**. Order stays unpaid, no commission/tax rows survive, no paid audit and no processed marker. Remove only that collision; replay the same signed event: paid once, both required entries once. Another replay remains a duplicate. |
| Older incomplete accounting recovery | A fixture already marked paid with an existing event marker and commission row receives its missing **144-cent** tax entry. Existing paid timestamp/order and commission row unchanged; no new paid audit. Replay creates nothing further. |
| Grouped fee itemization | Two $10 orders: exactly **123 cents** total platform fee, **95 cents** separately itemized processing, **2,218 cents** total charge allocation and two **50-cent** commission entries. Replay leaves each order at one paid transition. |
| Amount mismatch | Signed event with **2,754 cents** instead of **2,753** returns HTTP **500**; paid order and ledger unchanged; no completion marker for the mismatched event. |
| Caller permissions / isolation | Anonymous and signed-in synthetic ordinary buyer receive **42501** from privileged fulfillment. Service-only execution works. All intercepted test network traffic is restricted to `127.0.0.1:8001` and `localhost:8080`; six fixture orders remain six until cleanup. |

### Reconciliation of the replayed transaction

The signed fixture replays the earlier **$27.53** verification amount:

| Item | Cents |
|---|---:|
| Merchandise | 1,999 |
| Shipping | 500 |
| Platform fee (merchandise below $20) | 0 |
| Sales tax | 144 |
| Buyer processing | 110 |
| **Charged total / order allocation** | **2,753** |

Merchandise allocation also reconciles: **1,899 cents seller payout + 100 cents commission = 1,999 cents**. Commission and sales tax have their required revenue ledger entries; platform/processing fees remain separately itemized in the existing order ledger. The revenue table is not treated as the complete buyer charge and no accounting categories were invented for merchandise or shipping.

## Test runs and failures

- `bunx vitest run`: **235 passed**, 9 opt-in isolated checks skipped in the standard run.
- `bash scripts/verify-marketplace-accounting.sh`: **9/9 targeted integration checks passed** with fixtures applied and removed automatically.
- Total separately executed checks: **244 passed**.
- Preview compilation/type checking: **build OK**.
- Existing fee and cart-tax test files/calculation code were not changed. Accepted **14/14 V7** verification remains the accepted result and was not repeated or revised.
- Initial correction run exposed a PostgreSQL alias collision, a test timeout/type inference issue, and restricted shell-role cleanup permissions. These were corrected and the final runs passed. The final integration output's 23505 and amount-mismatch errors are deliberately induced negative checks, not unresolved failures.

## Cleanup, scope and limitations

- Deleted all six temporary orders, associated accounting/audit/event records, synthetic buyer and seller accounts, their identities/profiles and related account rows. Read-back counts are **zero**.
- Existing buyer agreement cleanup remains complete: `legal_acceptances` and `policy_acceptances` each contain **zero** rows in this draft.
- Removed transient `db/seed.sql`; no temporary fixture rows or demo password are replayed into future drafts. The runner retains only the instructions for recreating disposable synthetic fixtures explicitly when rerun.
- No Main/production reads or writes, production migrations, RLS/policy changes, Stripe live-setting changes, commissions/Live/international fee-policy changes, PB Store/Bazaar changes, acceptance, merge or publication.
- No new Stripe transaction, new external API call, paid service, infrastructure dependency or recurring job was introduced by these checks.
- **Evidence boundary:** this is a locally generated Stripe-format event signed with the configured sandbox secret, verified by the real signature verifier and then passed through a test-only adapter to the same fulfillment function. It is not claimed as a new Stripe-originated webhook delivery or new browser payment. The adapter exists only in the opt-in test, has no application HTTP endpoint, and cannot access non-loopback destinations.

Evidence logs: `/tmp/accounting-standard-tests.log`, `/tmp/accounting-integration-final.log`. Reproduction: `scripts/verify-marketplace-accounting.sh`; cleanup: `scripts/cleanup-marketplace-accounting.py`.
