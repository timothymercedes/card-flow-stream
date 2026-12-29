# Operational shipping correction — Dec 29 2026

## Status

NOT resolved in production. No publication, migration, real postage, payment, refund, withdrawal or customer-record update occurred. The prepared order policy change is NOT release-ready.

## Delivered in preview

Removed the merchandise-code input, Verify code, No barcode — I checked it by hand and Item checked display from the shared SellerHub fulfillment screen. Removed its direct item-verification write. Marketplace, Live and company-retail orders share that screen; inventory scanning was not changed. Finished-package Scan Package remains after postage generation. Existing records and private audit fields were retained.

Read the live smart_scan_complete function: untracked evidence gets the server's PBS-<identifier> shipment_reference, with no merchandise code. It records preparation separately from carrier acceptance. This existing path was preserved, not newly implemented or exercised with a real camera/package. Untracked eligibility remains restricted to eligible individual-card envelopes; this correction does not expand postage eligibility.

## Verification

- Full automated suite: 545 files pass, 4,807 tests pass, 9 tests skipped in one skipped file. The previously reported 15 failures are no longer present.
- Ten Bazaar failures were stale fixtures: strict carrier verification was added to checkout but the older supplier tests made unmocked carrier requests. Added explicit carrier-response fixtures and two rejection/outage cases proving no supplier/payment work occurs when verification fails. Production address checks were not bypassed.
- Three progress failures were stale assumptions: a shipped status or generated label was incorrectly expected to create prior preparation/acceptance events. Fixtures now include explicit packed/label/first-scan timestamps; delivery assertions verify their own milestone rather than invent transit history. Production milestone rules are unchanged.
- Two translation failures were an outdated generated sentence index. Regenerated it using the existing generator, not by changing expected assertions.
- Desktop 1280x1800 and phone 390x844 browser check: item-check controls absent and Generate Shipping Label available, with one clearly labeled browser-only order fixture and all writes blocked. This is presentation evidence ONLY, not functional fulfillment proof. The real signed-in Owner account had zero Needs Shipping orders; the first real-data check could not exercise a paid seller card.
- Independent review: clean, zero critical/high.
- Latest source build: build OK.

## Production error and proposed repair

The actual live order REST API returned HTTP 500 / 42P17 / infinite recursion detected in policy for relation orders for BOTH a description PATCH and a shipment_verified_at PATCH targeting the nonexistent all-zero order id. No matching row exists and no customer row was changed. Saved repeatable check in release-candidates/order-policy-repair/live-noop-check.py.

The two live UPDATE policies re-read orders in WITH CHECK. A candidate replaces those checks with direct buyer/seller identity checks, retaining all existing OLD/NEW triggers, read policies and grants. Eight live guard function bodies/hashes were read and copied byte-exact into the rehearsal; five update triggers are attached in this focused harness, not the entire live trigger chain.

However, focused local SQL tests on PostgreSQL 18.7 and 17.12 do NOT reproduce the baseline recursion. The candidate passes 22 after-change checks, baseline and rollback saves, and function hashes, but that is NOT proof of a production fix. The REST/SQL discrepancy must be reproduced faithfully before requesting application approval. The original diagnosis that these two policies alone explain the failure is not yet proven by the local rehearsal.

## Scope audit evidence and outstanding work

- Queried all public policies for direct self-reading FROM/JOIN expressions: only the two orders UPDATE policies matched.
- Queried visible mutual relation-reference cycles: none matched within the bounded 12-edge inspection. Queried policy-called non-definer functions reading their own policy's table: none matched. These are bounded structural checks, not exhaustive dynamic-function/security proof.
- Read the live orders trigger list and the eight financial/identity/carrier guards; retained their protection.
- Traced direct order writes in SellerHub, HostPaymentLog and the administration screen, plus service-side payment/refund/label paths. Existing Mark resolved controls directly change payment_status, which the member guard rejects; the old admin Mark refunded directly writes refund fields rather than proving a provider refund. These are additional workflow conflicts, NOT corrected or authorized by the policy proposal. They require reviewed trusted workflows, not permission widening.
- Order-adjacent policies read orders for disputes, cancellation records, insurance, reviews, shipment events, scans and receipts. No change to those policies was proposed. They need functional acceptance once the exact recursion is reproduced.
- Existing security packages independently pass again: 64 security checks plus one-reward race and rollback; 12 Flex checks plus rollback. Their apply files replace no order object modified by the proposal. This is a non-overlap check, not a combined full-database run. None was applied or marked fixed this turn.
- Full realistic checkout→payment→label→scan→carrier→delivery→withdrawal and refund workflows, PB Trade, Local Pickup, supplier fulfillment and staff-role acceptance are NOT verified by this batch. They need an isolated app/REST/provider test environment faithful to the production runtime. No simulated success is counted as completion.

## Costs and release boundaries

External transaction spend: $0. No additional paid service or infrastructure was purchased. Lovable credit cost was not measured in this run; do not treat $0 external spending as $0 development cost. No release approval is requested for the unproven policy candidate.
