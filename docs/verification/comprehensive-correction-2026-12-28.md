# Comprehensive correction — first shared batch, Dec 28 2026

## Status and evidence

The full 137-item work order is NOT COMPLETE. Original text is unchanged in docs/development/comprehensive-platform-work-order-2026-12-28.md; the permanent checklist identifies partial, blocked and unstarted requirements.

Baseline: b83416da. Changes belong to the next agent commit, not the published site. Tests ran Dec 28 2026 UTC. No publication, schema migration, production row correction, secret/provider setting change, real postage, payment or bank transfer occurred. Founder enrollment, referrals, earnings, payouts and spins remain false.

- PASS: 13 focused test files, 217 tests, zero failures (withdrawal figures, shipping/labels, order predicates, category guards, commission snapshots, untracked eligibility, Founder agreement helper and live-alert eligibility).
- PASS: `bash release-candidates/comprehensive-finance-shipping/run.sh`: 25 isolated SQL checks; retained order fingerprints and original function hashes match after reversal. No shared database writes. This proves only the candidate and its modeled dependencies, not installation or provider settlement.
- PASS: `scripts/comprehensive-orders-browser.py`: local browser with browser-only fixtures, all external data responses intercepted and all mutations blocked. 1280×1800 and 390×844; refunded and delivered counts match displayed entries in both relevant sections; section navigation intentionally resets filters; tracked details expose no buyer delivery-confirmation control; PB Store has no second PB Hub filter; no phone document overflow. These are UI tests, not RLS/integration proof. Other trade/server reads are deliberately refused and show partial-data alerts.
- PASS: newest platform build entry after application changes: build OK. No independent review findings left from this batch; its high-severity item-check/label-lock finding was fixed and regression-tested.
- Fresh deep security scan: 15 findings, not a clean result. Their published code/policy claims require current-runtime validation and remediation. No finding is suppressed here.
- NOT RUN: entire regression suite (prior baseline evidence is not a new pass), real checkout/refund/payout/postage, two-device live streaming, physical Android/iOS, all-role restricted queues and full division/dispute/appeal acceptance.

## Shared corrections and limitations

| Finding | Change and affected systems | Remaining limitation |
| --- | --- | --- |
| Withdrawal figure reads | `payouts.functions.ts` and paged `payoutFigures.server.ts` fail on unreadable figures; the balance read no longer collects seller postage | Actual balance and bank payout remain subject to existing restrictions; not exercised |
| Stale full-refund locks | Candidate `01-refund-lock-lifecycle.sql` preserves unrelated fraud holds, records confirmed full-refund lock releases permanently and does not change historical rows on installation | Unapplied; historical and partial-refund reconciliation require separately approved evidence |
| Stale percentage snapshot | `feePolicy.server.ts`, `stripe-connect.functions.ts`, `auctionCharge.functions.ts`, `liveSmartCheckout.server.ts` record the allocator's actual rate, including blended promotion | Future transactions only; no historic commission changed, no payment processed |
| Label lock and misleading milestones | `shippingStages.ts`, `labelEligibility.ts`, `shippingProviders.server.ts`, `shippingLabelFile.server.ts`, Seller Hub and bulk-print helpers distinguish item checking from prepared-package scanning | Standard order-file/envelope endpoints tested; raw stored URLs/column grants and PB Trade paths still need access work. Audited reprint requests and print/attach persistence are not implemented |
| Receipt/14-day completion/trust | Shared helper and candidates `02-untracked-completion.sql`, `03-trust-completion.sql` start four hours after qualifying confirmation/completion, preserve non-carrier evidence and exclude unresolved problems | Live RPCs still have old behavior; candidate scheduler is not wired or approved |
| Order filters/actions/divisions | `unifiedOrders.ts`, `orderList.ts`, `orders.tsx` share counting/display predicates, remove tracked buyer confirmation and map PB Hub to PB Store | Full seller/all-division acceptance open |
| Non-card API calls | `scannerGame.ts`, `vault.tsx` require supported card categories for catalog matching/enrichment | Entire platform's category/provider paths not audited |
| Founder loading/agreement | `founderEnrollment.*`, `founderProgram.server.ts`, `FounderJoin.tsx` expose read errors and require a current agreement | No Founder agreement is stored; complete applications/invitations require the real agreement and separate opening approval |
| Private/test live push | `liveStartAlert.ts`, `push.functions.ts` refuse private shows and blocked outbound environments; current SQL notification trigger already excludes private shows | Not all other producers/device recognition/history-noise cleanup verified |

## Historical reconciliation — approval/evidence required

Both original locks are still unreleased. Queries are read-only and do not establish provider refund success.

1. $31.34 — lock bcc0d8fd-f348-48e8-a29d-3a377eb24e59, order PB-001002 / 1c2a9da4-ac2d-4787-922e-5fb711cbf98d. Stored payment status refunded, refund $33.98 and refunded_at May 22 2026; order cancelled, seller payout amount absent and charge identifier absent, payment-intent identifier present. Needs original account/environment and Stripe-confirmed refund/accounting evidence before auditable lock release.
2. $23.75 — lock 4fb22dc5-d7c6-42a6-977f-7b52923f5742 references e2d09719-a51e-4b35-ab36-83e7c72bd0c1, which has no matching current order. The orphan remains recorded. Recover original payment/refund evidence; never invent or recreate a financial order merely to clear the hold.
3. The two delivered seller orders total 374 net cents. Their buyer-receipt eligibility timestamps omit the required four hours; a separate evidence-based date/rate correction is required, not an automatic backfill.
4. Duplicate financial-reconciliation jobs (14/35) and stripe-reconciliation jobs (15/36) were observed. Existing migration notes require successful replacement-run evidence and approval before retiring legacy schedules; no schedule changed.

## Release blockers and open work

The three SQL candidate parts require separate Owner approval before adoption. They are not a complete authorization package for raw-label grant changes, audited reprints, partial-refund accounting or the scheduler. No existing hold is released by installation. Historical release remains a separate action after provider evidence.

Security validation, all 59 Shippo references, remaining notifications/listings/media/permissions/timesheets/native fixes and full end-to-end acceptance remain open in the checklist. An isolated provider-backed team environment and authorized physical-device/staff-code sessions are needed for the acceptance that cannot safely run against shared customer records. No credential is declared missing merely because a check lacks access.

## Cost

Recorded chat cost was 35.36 credits at an interim check, not final billing. No new external service, paid infrastructure or provider transaction was purchased. Running-cost billing was not measured here.
