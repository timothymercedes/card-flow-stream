# PullBid Live — November 29 security remediation verification

## Scope and release status

Baseline Main: `e222e994`. This is a continuation, not a redesign or replacement of earlier WHIP, OBS, profile, or security work.

**Source mitigations are implemented and fixture-tested. Production findings are not certified resolved.** Only read-only production metadata and two image-reference format counts were queried. No customer/provider identifiers, credential values, chats, cards, order records, or media bytes were read. No write SQL was executed, candidate applied/registered, bucket changed, provider called, data repaired/deleted, secret rotated, or application published/deployed.

The authorization rule is: **current verified identity, record ownership/participation, and current permissions must authorize every operation—including direct database calls, realtime payload reads, and repeated object requests.** Client identifiers, flags, cached roles, email matches, and supplied metadata are not proof.

The available saved deep report contained **11 individual records: 4 Critical + 7 Warnings**, representing the requested eight areas (three Connect paths and two trading disclosures are separate records). These counts differ from the screenshot grouping of 2 Critical + 6 Warnings. No scanner finding was suppressed, ignored, or marked fixed.

## Per-finding evidence

| Finding | Confirmed root cause | Actual mitigation / files / database boundary | Observed tests | Status |
| --- | --- | --- | --- | --- |
| 1. Three Stripe cross-account paths | Caller-owned `stripe_accounts` rows contain caller-editable provider IDs; a seller-row check alone cannot authorize a provider login/onboarding/update operation. Sibling offer handlers also trusted stored intent IDs, giveaway charges omitted provider binding, and Bazaar adopted customers by email. | Existing `stripeOwnership.ts` provider-account checks remain. Added `assertCurrentPaymentActor`: current authenticated user must equal the handler identity; current active-account RPC must succeed; support access additionally requires current staff. `stripe-connect.functions.ts` rechecks before each link/fallback and after account lookup latency. Optional status uses an authenticated caller/RLS client instead of privileged JWT-only reads. Checkout stamps are buyer/seller/unpaid/not-closed constrained. `verifyOfferIntent` binds retrieved intent, buyer, seller, queue item, amount, currency, Customer and method before stored-intent capture/cancel. Both offer implementations persist provider fields only after existing caller/item/card checks; legacy queue offer entry points delegate to that same engine. Giveaway shipping verifies the host Customer/method before buying a label and again before charging. Bazaar Customer resolution never adopts/relabels by email. Detached saved-card recovery deletes only the verified caller's local row without an unattached provider mutation. 0075 seals financial identity writes; **0076** seals queue-offer writes, including individual-column grants. | `finalLockdown.server.test.ts` **50 passed**: three Connect allowed/denied paths, forged identity, suspension/demotion during provider latency, Customer adoption, saved-card attachment, detached recovery, offer cancellation/capture/expiry ownership, and trade/catalog fixtures. `giveawayPaymentOwnership.server.test.ts` **4 passed**: seller denial, foreign Customer, bad attachment/provider failure, authorized host reaching a mocked label purchase. Payment isolation/confirmation/fees suites also passed. | Source verified with fixtures; provider identity audit and database enforcement pending approval. |
| 2. Suspended administrator can grant/modify roles | Current production `admin_assign_role`, `admin_remove_role` and `has_role` check retained role rows, not current suspension/disabled status. Direct role calls bypass frontend controls. | Preserved unapplied **0072/0074**: authoritative active/disabled/suspension checks; serialized role/suspension handling; raw target owner/admin hierarchy protection; owner cannot be assigned/removed; direct authenticated role-table writes AND-denied. 0074 updates `has_role` so existing privileged RLS/RPC consumers lose inactive authority too. Existing global active-bearer middleware remains; Connect now additionally checks freshness at the operation boundary. | `securityAccount.server.test.ts` **9 passed**, `securityEight.test.ts` **50 passed**, `secondSecurity.test.ts` **32 passed**, plus new actual-handler Connect suspension/demotion negatives. SQL hierarchy assertions are static contracts, **not live role mutation tests**. | Production vulnerability remains until prerequisite SQL is approved and enforced. |
| 3. Public unpublished catalog | The former public Coming Soon detail/list used privileged draft reads; previous 0075 draft restriction also accidentally excluded legitimate catalog/fulfillment/viewer team review. | Public Coming Soon endpoints still return no draft rows and never invoke a privileged draft query. Revised **0075** restrictive product/variant boundary retains active published shopping and current owner/admin/platform staff plus the **actual existing store roles** `owner/admin/catalog/fulfillment/viewer`; former or inactive staff cannot use that exception. Existing authenticated catalog management and anonymous shopping projections remain separate. | Public guessed draft/list denial in `finalLockdown.server.test.ts`; current-team/public boundary contracts in `finalLockdownMigration.test.ts` **8 passed**. | Source verified; revised product/variant policy execution pending. |
| 4. Extra unpaid/duplicate break slots | Direct INSERT accepts an existing paid order without binding its exact slot set or remaining entitlement. | Preserved **0075** direct table/column INSERT revokes, restrictive denial, stream-row lock, unique slot index, caller-derived new-order reservation, duplicate/out-of-range/10-per-request bounds, immutable buyer/order/stream/slot/amount, and count/amount reconciliation. Positive-price reservations remain awaiting payment; no client flag marks them paid. Owner-only paid-slot read and wheel-write guard require matching paid order parties/timestamp before reveal. No historical slots/orders changed. | `finalLockdownMigration.test.ts` **8 passed** covers these SQL contracts; live auction/payment/fee regressions passed. | Candidate only; actual transactional/RLS and same-slot race tests remain required. |
| 5. Trading cross-user paths | Discovery previously bypassed Vault/wishlist RLS; the real `trade_create` definer still accepted a known private counterpart card ID and copied its private details. Direct trade RPCs lacked active-account checks. | Existing discovery/builder RLS reads remain. `trades.functions.ts` now RLS-checks every offered/requested card before create/counter; counter parent must name the caller as recipient and remain pending; rating reads are caller/RLS-scoped. **0076** adds owner-level AND per-card privacy checks inside the actual definer before private card snapshots; `trade_create`/`trade_action` reject inactive callers; staff action uses current staff authority. Table/column workflow write gates prevent direct private-record mutation. Existing ownership, participant, locks, two-sided receipt, issue and completion logic is retained verbatim. | Actual create allowed/denied, foreign offered-card denial, hidden requested-card denial and parent-counter denial in the **50-test** handler suite; `tradeRules.test.ts` **4 passed**; `securityFollowupMigration.test.ts` **8 passed** verifies the definer contracts and exact rerun fingerprints. | Source verified; SQL/RLS execution pending. Mutual suggestions cannot disclose private reverse wishlists; no service bypass was restored. |
| 6. Private chat survives withdrawal | `is_stream_staff` trusts orphaned moderator records. In addition to dedicated staff chat, private-audience messages in `chat_messages` were appended directly from realtime payloads and retained in general message state. | Preserved **0074** current collaboration/manual grant provenance and restrictive staff-chat RLS. `streamChatAccess.ts` adds mixed-audience reads: public-only guest query, private query only after current permission, permission recheck before returning. `live.$id.tsx` treats message events only as IDs/invalidation, then fetches authorized content for state and notifications; pending/revoked refreshes purge private rows; account/stream/request versions reject stale responses. Membership/role events, focus and a bounded heartbeat refresh both paths. **0076** replaces the exact old permissive mixed-chat predicate with guest-safe CASE and adds an AND read gate plus caller-owned active INSERT gate. Current host/manual moderator/collaborator and authorized global staff access is preserved. | `streamChatAccess.test.ts` **20 passed**: guest/unrelated/revoked/suspended denial, host/current staff positives, latency withdrawal, same-session removal and stale responses; 0074/0076 SQL contracts passed. | Source verified; real RLS/realtime withdrawal behavior pending. Cached screen clearing has a 15-second fallback if events are missed; already received content cannot be erased remotely. |
| 7. Suspended-store Bazaar photos | Former one-hour signed capabilities survive later suspension. | Existing `serveSecurityMedia` checks store/account/association before storage download and again before releasing bytes; no redirect or reusable storage link, `no-store` response. No protected-bucket signer remains. New service-only **0076** association helper matches raw paths, legacy absolute storage references and supplier query-normalized references without returning URLs/tokens; it recognizes published associations across multiple products while rejecting ambiguous stores. It uses the actual `text[]` schema, not a guessed JSON type. **0072** keeps the restrictive direct-storage SELECT denial. | `securityMedia.server.test.ts` **31 passed**: active public success, suspension on the next request and during latency, raw/legacy reference compatibility, versioned supplier reference, fixed errors and non-followed redirects; `protectedMedia.test.ts` **4 passed**. | Request authorization source verified; direct Storage API enforcement/old-link expiry pending. Supplier-origin public originals cannot be revoked by this app. |
| 8. Former team member retains private photos | A signed link/session cached during membership remains a capability after member removal. | Existing byte route reloads current membership/role per request and after download latency. Removed members have no private owner/team exception; active public published images remain public independently of membership. **0072** AND-gates current team uploads/deletes while retaining the original permissive policies and owner/uploader folder boundary; direct byte/signing access remains denied. No bucket was made public. | Current catalog-member private success followed by same-reference removal denial; removal during latency; owner private preview; former/suspended staff denial in the **31-test** media suite. | Source verified; real storage upload/delete compatibility and legacy link expiry still need approved validation. |

## Inspected caller and operation inventory

“Inspected” below means source read or source trace, not a real-account/provider run.

| Rule surfaces | Inspected operation / disposition |
| --- | --- |
| Seller bank setup, payout dashboard, verification gate; admin seller-support action | `/payouts`, `SellerVerificationGate` and admin caller traces resolve to onboarding/login/update/support functions. These read seller-scoped `stripe_accounts`, independently retrieve the provider account, verify binding, check current actor/staff, then call `accountLinks.create` / `accounts.createLoginLink`. Status sync also verifies/rechecks. No separate legacy Edge Function implementing those Connect actions was found. |
| Saved-card setup/sync/list/default/remove | `buyerPayments.functions.ts`: authenticated caller ID throughout; method attachment checked; unrelated default does not clear the current default; detached local recovery now avoids provider mutation. |
| Cart/checkout, auction winner/retry, offers and giveaway shipping | `stripe-connect.functions.ts`, `auctionCharge.functions.ts`, both create-offer handlers, all accept/cancel/decline/counter/expiry operations, legacy queue-offer wrappers, and `shippo.functions.ts` read. Ownership gaps fixed as above. Freshly created local provider intents are not treated as caller-supplied stored references. |
| Retail Buy Now/cart, payment confirmation, test checkout, accepted Marketplace offer preparation | `bazaarCheckout.functions.ts` derives caller and sandbox environment; shared server Customer resolution fixed. Confirmation checks provider-returned session ownership; test checkout is staff-gated; accepted-offer preparation is caller/offer/listing scoped. Existing fees/totals/shipping/manual supplier fulfillment are unchanged. |
| Tips/promotions, seller balances/withdrawals, administrative releases/trust, reconciliation | `stripe-connect.functions.ts`, `payouts.functions.ts`, reconciliation caller source read. Tips verify seller destination; promotions intentionally belong to the platform. Ordinary reads are seller-derived; privileged calls retain role checks and depend on 0074's current `has_role` plus the global active-account gate. Preview withdrawal block remains. No earnings schedule or financial policy changed. |
| Payment webhooks and scheduled reconciliation | Agent source review traced legacy signature-verified Stripe webhook, managed environment-isolated payment webhook and cron-authenticated reconciliation route. No webhook/auth provider configuration changed or exercised. |
| Trading discovery/builder/create/counter/rating/list/progress/staff tools; Vault lock reader | `trades.functions.ts`, real three SQL definitions, existing participant RLS, staff route RPC and owner lock-reader trace inspected. Private reads stay caller-scoped; direct definer gaps fixed in 0076. Reputation totals remain aggregate-only. No completed trade or reward was modified. |
| Live normal/private-audience chat, dedicated staff panel and quick staff composer | Both chat tables, initial reads, notifications, realtime handlers, current collaboration/membership/grant policies and helper definitions inspected. Mixed-audience path is now covered, not just the dedicated panel. |
| Bazaar landing/product/store/cart/detail/admin catalog/preview; product/store photo uploads | Public shopping projection, authenticated catalog/preview, Coming Soon consumers, `BazaarImage`, `ProtectedMedia`, byte route and storage policies read/traced. Upload calls remain in ProductEditor/store dashboard; no current direct Bazaar object removal caller was found. Original storage deletion-policy compatibility is still a release test, not presumed solved. |
| Claim evidence and Stories/retained media | Existing protected callers/route and preserved focused suites verified; no private-bucket signed/public URL issuer or application `purge_old_perf_data` RPC remains in the source search. Unrelated public-bucket URL issuers and generated type declarations were deliberately left alone. |

## Exact read-only database/storage evidence

- Current role assignment/removal and `has_role` still lack the proposed current-account gate. Current `is_stream_staff` still authorizes from a retained moderator row alone.
- Current mixed-chat policies call `can_see_mod_chat`; both chat tables are in realtime publication. 0076 covers this distinct table instead of relying only on the dedicated staff policy.
- Current financial identity and queue-offer policies permit the caller-writable references described above. Order INSERT/update guards already prevent client financial identity/paid fabrication; those were read and are preserved.
- Current break INSERT checks paid buyer/stream but not exact entitlement; a unique stream/slot index already exists. 0075 remains necessary for direct-insert denial and atomic reconciliation.
- Current Bazaar policies explicitly authorize `owner/admin/catalog/fulfillment/viewer` reads; 0075 was corrected to preserve them. Current upload policy authorizes owner/admin/catalog in the current store with caller's uploader folder; original delete is uploader-bound.
- `bazaar_products.images` is **text[]**. The new media association SQL was corrected to `unnest`, with a schema preflight assertion. Fixture-only legacy URL compatibility is not a claim that such stored production URLs exist.
- All three protected buckets are currently private. The restrictive proxy policy is **absent** in production.
- Production checks returned **false** for: `security_actor_active`, `security_current_staff`, `security_catalog_visible`, `get_paid_break_slots`, new media-association helper, moderator provenance column, and protected proxy policy. Publishing source alone cannot close those database/storage findings.
- Count-only checks returned **0 stored signed Bazaar product image references and 0 stored signed store logo/cover references**. This does not prove previously issued transient signed links are expired.
- Production body hashes of `trade_create`, `trade_action`, `trade_staff_action` match the three saved repository definitions exactly. 0076 accepts those fingerprints or its own revised fingerprints on rerun; any unknown later definition aborts before changes. No record is repaired by inference.

## Observed test and compilation results

Final focused run at **17:49:34 UTC**, duration **7.53 seconds**: **20 suites passed; 274 tests passed; 0 failed; 0 skipped**. Command: `bunx vitest run` with the following explicit files and `--maxWorkers=2`.

| Suite | Passed |
| --- | ---: |
| finalLockdown.server.test.ts | 50 |
| securityFollowupMigration.test.ts | 8 |
| giveawayPaymentOwnership.server.test.ts | 4 |
| securityMedia.server.test.ts | 31 |
| finalLockdownMigration.test.ts | 8 |
| securityEight.test.ts | 50 |
| protectedMedia.test.ts | 4 |
| ownerFinanceSecurity.test.ts | 3 |
| stories.test.ts | 3 |
| retainedContent.test.ts | 4 |
| secondSecurity.test.ts | 32 |
| securityAccount.server.test.ts | 9 |
| streamChatAccess.test.ts | 20 |
| tradeRules.test.ts | 4 |
| paymentConfirmation.test.ts | 7 |
| marketplaceFee.test.ts | 13 |
| paymentSafety.test.ts | 5 |
| liveAuction.test.ts | 3 |
| bazaarCheckout.test.ts | 13 |
| secondCheckout.server.test.ts | 3 |

An intermediate run had one actual fixture failure: the expiry-job query mock lacked `.lt`. The mock now actually filters expired rows and the test asserts that the stored intent was retrieved; the final run passed. It was not reported as a pass while failing.

PostgreSQL parser validation (no database execution): **0072 41 statements/2 PL/pgSQL functions; 0074 63/7; 0075 31/4; 0076 27/3—all parsed successfully.** SQL-body fingerprint rerun contracts passed too. Parsing does not prove grants, overloads, RLS policy composition, transactional rollback, Storage API deletion, or race behavior.

The platform's automatic compilation reported **build OK** at **17:49:12 UTC** after final source edits and again at **17:52:24 UTC** during final verification. No manual production build/typecheck command was run: the project harness owns those checks. `git diff --check` passed. No real authenticated browser/payment/provider end-to-end run is claimed: production gate prerequisites are unapplied and such a run would not verify this candidate's enforcement.

## Security scanner evidence

- Basic scan rerun: **0 active/new findings; 53 previously user-ignored checks**. None were changed or re-ignored. This quick result is not a clean bill of health.
- A deep scan was started when the tool became available. It analyzes saved snapshot **`5fad1ed6`**, not later final refinements/tests/documentation. That snapshot commit was created during the scan-save lifecycle; a subsequent final commit is therefore unavoidable without rewriting history.
- The deep scan result is asynchronous and is not claimed complete/resolved here. Its notification will supply the result; no polling or second deep-scan request was used.
- A scan against the final saved commit and another after approved enforcement are still required. Editor UI: open **Security** (shield icon; or chat `...` → **Security**) and choose **Run/Rescan** to start a fresh review after this save. Do not mark database-dependent findings fixed before live evidence exists.

## Approval-gated release order and remaining blockers

1. Review this diff together with the preserved prior candidates. Validate the exact batch **0072 → 0074 → revised 0075 → 0076** on an explicitly authorized isolated database/auth/storage environment. No candidate is in the registered migration directory.
2. Execute real anonymous/unrelated/current owner/current team/current staff/former staff/suspended admin cases there. Run the candidates twice; force prerequisite/fingerprint failure and verify rollback. Test two simultaneous claims for the same slot, paid-order replay, unpaid reveal denial and unchanged amounts/fees. Source fixtures/static assertions are not these tests.
3. Validate original store team upload/delete behavior through the Storage API while keeping direct private SELECT denied. If deletion requires SELECT, approve a narrowly authorized server mutation path rather than weakening the byte proxy. No live settings should be guessed.
4. Review historical break reconciliation and ambiguous moderator grant provenance. Current manual grants need host reconfirmation where provenance cannot be proven; preserve all records. Verify server-managed provider ownership bindings in an authorized test environment; missing/mismatched ownership must fail closed, not be silently relabeled.
5. Obtain separate explicit approval for the controlled production database/security batch and compatible application rollout. Buckets already being private is not enough. Source and database cutover must be coordinated; missing helpers deliberately deny access rather than falling back to the unsafe public path.
6. Account for previously issued one-hour signed links: new proxy requests are revocable, old capabilities may remain usable until expiry. Immediate invalidation would need a separately reviewed storage/key action; none was attempted. Already downloaded copies and supplier-origin public originals cannot be remotely revoked.
7. Run final-commit and post-enforcement scans plus real cross-account verification. **Do not publish with unresolved Critical findings.** Nothing in this turn authorizes publication, real charges, withdrawals, automatic CJ fulfillment, or the separate WHIP cutover.

## Changed files since baseline (24)

- `AGENTS.md`
- `src/lib/AGENTS.md`
- `roadmap.md`
- `docs/security-remediation-nov29-review.md`
- `release-candidates/security-lockdown/0075_final_security_lockdown.sql`
- `release-candidates/security-followup/0076_security_authorization_followup.sql`
- `src/lib/stripeOwnership.ts`
- `src/lib/stripe-connect.functions.ts`
- `src/lib/buyerPayments.functions.ts`
- `src/lib/bazaarCheckout.server.ts`
- `src/lib/shippo.functions.ts`
- `src/lib/createOffer.functions.ts`
- `src/lib/offers.functions.ts`
- `src/lib/queueActions.functions.ts`
- `src/lib/trades.functions.ts`
- `src/lib/streamChatAccess.ts`
- `src/routes/live.$id.tsx`
- `src/lib/securityMedia.server.ts`
- `src/lib/finalLockdown.server.test.ts`
- `src/lib/finalLockdownMigration.test.ts`
- `src/lib/securityFollowupMigration.test.ts`
- `src/lib/giveawayPaymentOwnership.server.test.ts`
- `src/lib/streamChatAccess.test.ts`
- `src/lib/securityMedia.server.test.ts`