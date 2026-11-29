# PullBid Live — final security lockdown review

Date: November 29, 2026. Baseline: `8c8fcb19b18e84958d21e4dace968a997c49e199`.

## Release status

**Main source remediation and an unapplied candidate only. Production is not certified secure.** No migration was applied/registered, no live policy/grant/bucket was changed, no customer records or credential values were read, no provider/payment action occurred, and nothing was published/deployed.

The completed deep scan analyzed the baseline saved commit, not this diff. Its actual result is **4 Critical + 7 Warning records (11 individual records)** across the user's eight requested areas. Three Connect entry points and two discovery disclosures account for the difference from the stated 2 Critical + 6 Warnings. No finding was ignored, suppressed, or marked resolved here.

The final basic scan returned 53 previously user-ignored checks, **0 active and 0 new checks**. This is NOT proof that the code-level findings are resolved. A deep scan of the newly saved commit remains required; the deep-scan tool used this turn only analyzes the previously saved version and cannot certify these subsequent edits.

## Finding-to-mitigation mapping

| Area / exact scan records | Actual source / SQL mitigation | Observed tests |
| --- | --- | --- |
| Stripe: `lov_finding_d1e117c9bcc1c035`, `lov_finding_d8ab85227772dbcf`, `lov_finding_f4afac7f4646b583` | `stripeOwnership.ts` verifies provider account ID and `metadata.seller_id`. `stripe-connect.functions.ts` invokes it before onboarding, update, seller dashboard and admin support links; also before live checkout destinations, tip transfers and account status sync. Admin support role reads use the caller's RLS client. Checkout orders now initially read through caller RLS and verified buyer ownership. Customer reuse filters authoritative user metadata and never adopts/relabels a Customer by email alone. Privileged imports in that module are deferred inside handlers. Candidate 0075 revokes table AND column INSERT/UPDATE/DELETE on `stripe_accounts` and `buyer_payment_methods`, with restrictive write-denial policies; existing verified server handlers retain writes. | Actual fixture handlers test all three link denials/positive ownership, provider failure and former admin denial. Buyer fixtures test unrelated/deleted customers, attachment mismatches, legitimate attachment, and an unrelated default selection without clearing the current default. |
| Stripe sibling saved-card paths | `buyerPayments.functions.ts` validates existing Customer ownership and the provider attachment before detaching; failed detach no longer deletes the local record as though successful. `auctionCharge.functions.ts` checks the saved Customer/method and seller's provider identity before charging. Both `createOffer.functions.ts` and `offers.functions.ts` validate buyer Customer/method ownership before offer authorization; the two counter-payment paths verify before cancelling/recharging. | Both actual create-offer handlers reject foreign Customer mappings without creating payment intents and preserve valid owner creation. Both counter handlers reject corrupted references before cancellation or charge. Shared provider-identity negative/positive fixtures exercise the guard used by auction charging. No real payment was attempted. |
| Suspended administrators: `lov_finding_035b801399c4d6b1` | Existing **unapplied** 0072/0074 are preserved. 0074 changes `has_role` to current account status and suspension-aware authority and keeps raw target owner/admin hierarchy protection. Role RPCs serialize role/suspension checks; existing `securityAccount.server.ts`/`start.ts` enforce current active account authorization before authenticated server functions. These are not production-enforced until the prerequisite batch is approved/applied. | `securityAccount.server.test.ts` covers active member/admin/owner, suspended/disabled actors, unknown status and malformed sessions. `securityEight.test.ts` and `secondSecurity.test.ts` retain SQL hierarchy/protection contracts. Live SQL role denial was not executed. |
| Unpublished catalog: `lov_finding_0961daaa155ae248` | Removed both public service-role draft reads from `bazaarComingSoon.functions.ts`; public callers now receive no drafts. Dashboard review remains separate. Removed the draft-supplier association fallback from `securityMedia.server.ts`. Candidate 0075 adds restrictive product and parent-variant publication boundaries: active published catalog stays public; drafts require current actual store owner, store owner/admin role or current platform owner/admin. `AGENTS.md` now reflects this request instead of the prior public Coming Soon draft rule. | Actual public handlers return empty/null without any privileged read. Discovery of a genuine supplier draft no longer authorizes anonymous photo bytes. Static SQL contracts cover active publication, owner/admin exception, variant parent protection and guest denial. |
| Break claims: `lov_finding_aa5efac3af5eafef` | Candidate 0075 revokes direct INSERT including column grants and AND-denies authenticated inserts, so an old paid order cannot be replayed for extra slots. The owner-executed reservation RPC retains creation of a **new awaiting-payment order** for the exact selected immutable slot set, authenticates caller, rejects duplicates/out-of-range/>10 slots, locks the stream and uses unique slot enforcement. It reconciles count/amount atomically. Identity trigger forbids retargeting buyer/order/stream/slot/amount. Owner-only `get_paid_break_slots` and a stream-write trigger require matching paid order parties and payment timestamp before a claimed slot can be revealed. `live.$id.tsx` reads that verified paid set and handles denial without announcing a successful reveal. | Eight candidate contract tests check grants, invoker/table-owner boundary, cardinality, lock ordering, unique protection, unpaid reservation preservation, paid reveal checks and repeatable DDL. **These are static SQL tests, not a real concurrency/RLS execution.** |
| Trading: `lov_finding_f2f1e3e9c5f680a7_1947b0a1`, `lov_finding_f2f1e3e9c5f680a7_519d4592` | `trades.functions.ts#getTradeDiscovery` uses `context.supabase` for every wishlist/Vault/collection/profile read; it no longer bypasses owner/per-card Vault or private wishlist RLS. Unknown reads fail closed. Builder Vault reads also use caller RLS before its additional visibility helper, preventing the helper from bypassing owner-level privacy. Existing participant-checked trade-write RPCs are unchanged. | Actual handler fixtures hide private cards and private owner collections, retain allowed public matches, omit unauthorized reverse-wishlist matches, preserve owner's offerable cards and reject failed reads. `tradeRules.test.ts` checks participant denial and two-sided completion. Simulated RLS is not live policy execution. |
| Private chat: `lov_finding_bd144ee50b03f5aa` | Existing 0074, `streamChatAccess.ts` and the live-room caller are preserved: moderator provenance must be manual host grant or corroborated current accepted collaboration plus participant membership. Old ambiguous rows are retained but untrusted. Restrictive chat RLS AND-gates old permissive policies; client reads recheck authority and stale request versions instead of displaying realtime message payloads directly. | Twelve chat tests cover host/manual moderator/current collaborator, unrelated/removed/suspended denial, withdrawal during read latency, same-session removal, stale account-switch responses, unknown authorization and bounded history. SQL/realtime API execution remains unverified. |
| Suspended-store Bazaar images: `lov_finding_17932764bbbaf5bb` | Existing per-request byte authorization plus restrictive proxy SELECT candidate 0072 are preserved. No signed/public URL issuer remains for Bazaar media. Store status is checked before download and again before releasing bytes; no-store response headers and no redirects remove reusable app-issued capability links. Draft teaser authorization is removed in this diff. | Anonymous active published photo succeeds; identical reference after suspension fails; suspension during storage latency fails before bytes release. |
| Former-team Bazaar images: `lov_finding_72cf47a684155344` | Existing byte proxy re-queries current membership on every request and after latency, rather than trusting cached team roles. 0072 restrictive storage policy preserves current permitted mutations but denies former members. The proxy SELECT restriction is NOT weakened. | Current catalog member reads a private draft image; same reference after removal fails; removal during download fails. Legitimate public active images remain public independently of former private team privileges. |

## Read-only production metadata evidence

Only schema/function/policy/index metadata was inspected; no Stripe IDs, keys, publishing URLs, customer records, chats, wishlists, orders or media bytes were selected.

- `stripe_accounts` currently permits authenticated seller INSERT/UPDATE constrained only by `seller_id`; this does not bind the provider account identifier. `buyer_payment_methods` similarly has owner-scoped mutable provider references. 0075 closes these write surfaces; provider validation protects against inconsistent historical mappings rather than assuming the row is trustworthy.
- `wishlist_items` SELECT is owner-only. Vault has owner-setting and per-card visibility policies. Caller-scoped discovery now honors the actual combination instead of privileged reads.
- Current break INSERT only checks a paid order's buyer/stream, not remaining entitlement. Current reservation function already creates positive-price orders as `awaiting_payment`; 0075 deliberately preserves that behavior instead of falsely marking a new order paid. Function/table ownership both read as the same database owner. Unique `(stream_id,slot_number)` indexing already exists; the candidate also asserts duplicates and preserves an explicit unique boundary.
- Current `is_stream_staff` still trusts a moderator row without current relationship corroboration. 0074 is still the required database correction.
- Existing Bazaar storage staff SELECT permits reusable signed reads until the 0072 proxy restriction is applied. Upload and uploader-delete policies exist; they are not removed by 0075. Direct Storage API deletion compatibility with the restrictive proxy SELECT still needs separately authorized isolated verification.
- All 0075 referenced business columns were reconciled against read-only column metadata/current function definitions. Preflight asserts prerequisites, known function/table ownership, historical buyer/seller/stream agreement, duplicate slots and exact historical slot amount/count reconciliation. **Historical row reconciliation was not run**; no repair is inferred or performed.

## Exact observed verification

Final focused run: **16 files passed, 209 tests passed, 0 failed**, at 17:29 UTC; elapsed 5.80 seconds.

| Suite | Passed |
| --- | ---: |
| `finalLockdown.server.test.ts` | 25 |
| `finalLockdownMigration.test.ts` | 8 |
| `securityEight.test.ts` | 50 |
| `securityMedia.server.test.ts` | 27 |
| `protectedMedia.test.ts` | 4 |
| `ownerFinanceSecurity.test.ts` | 3 |
| `stories.test.ts` | 3 |
| `retainedContent.test.ts` | 4 |
| `secondSecurity.test.ts` | 32 |
| `securityAccount.server.test.ts` | 9 |
| `streamChatAccess.test.ts` | 12 |
| `tradeRules.test.ts` | 4 |
| `paymentConfirmation.test.ts` | 7 |
| `marketplaceFee.test.ts` | 13 |
| `paymentSafety.test.ts` | 5 |
| `liveAuction.test.ts` | 3 |

The platform's automatic typecheck/build reported **build OK** after the final source edits. Two actual intermediate type incompatibilities (provider `deleted` typing and a fixture metadata union) were corrected; no unresolved compiler failure remains. No manual production build/typecheck was started because the platform runs them automatically. `git diff --check` passed. Full source scanning found no protected-bucket `createSignedUrl`, `createSignedUrls` or `getPublicUrl` issuer; the remaining match is the security test that checks their absence.

SQL was statically reviewed and tested as text. It was **not executed or validated by a PostgreSQL parser/server**; transactional rollback, rerun semantics, real JWT grants, races, Storage API behavior and realtime revocation are not claimed proven.

## Controlled release prerequisites — separate explicit approval required

1. Review this consolidated diff and the unchanged prior security candidates. Validate **0072 → 0074 → 0075** on an isolated schema/auth/storage environment first. No new project/draft was created here.
2. Exercise real anonymous/unrelated/current owner/admin/suspended/former-team credentials against SQL/RLS and Storage API. Run the candidate twice and test forced preflight failure/transaction rollback. Prove concurrent same-slot reservations yield one winner, a paid order cannot gain extra slots, exact order count/amount remains bound and unpaid reservations never become paid entitlement.
3. Resolve any historical ambiguous/overallocated slot data through separately approved review without deleting records. Verify provider-side seller metadata and buyer Customer/method attachment in a separately authorized environment; missing ownership metadata must fail closed, never be guessed or silently rewritten.
4. Approve the controlled production security batch separately. Preserve upload/delete workflows under the byte proxy; if direct Storage API deletion requires SELECT, use a separately reviewed authorized mutation path rather than reopening direct private reads.
5. Approve the compatible application rollout separately. Until the batch/rollout is complete, production findings remain open; missing prerequisite functions deliberately refuse access. Existing previously issued signed links can remain usable until expiry; already-downloaded copies cannot be revoked. App authorization cannot revoke supplier-origin public images outside app control.
6. Run a **deep scan against the final saved source**, then a post-enforcement basic/deep scan and real cross-account verification. Do not publish with unresolved critical findings. Baseline deep results must not be represented as a post-fix scan.

The existing WHIP additive/cutover/retirement approval sequence remains independent and unchanged. 0073 profile privacy, fees, settlement, supplier fulfillment, marketplace sale modes, PB Store and PB Bazaar fixed-price rules were not changed. This review is not proof of real Stripe/Cloudflare/OBS or real-account end-to-end behavior.

## Changed files (17)

- `AGENTS.md`
- `roadmap.md`
- `docs/final-security-lockdown-review.md`
- `release-candidates/security-lockdown/0075_final_security_lockdown.sql`
- `src/lib/stripeOwnership.ts`
- `src/lib/stripe-connect.functions.ts`
- `src/lib/buyerPayments.functions.ts`
- `src/lib/auctionCharge.functions.ts`
- `src/lib/createOffer.functions.ts`
- `src/lib/offers.functions.ts`
- `src/lib/trades.functions.ts`
- `src/lib/bazaarComingSoon.functions.ts`
- `src/lib/securityMedia.server.ts`
- `src/lib/securityMedia.server.test.ts`
- `src/lib/finalLockdown.server.test.ts`
- `src/lib/finalLockdownMigration.test.ts`
- `src/routes/live.$id.tsx`