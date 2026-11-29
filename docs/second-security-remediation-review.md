# Second security remediation — Main review only

Date: November 29, 2026. Starting Main: `b28c73b917e915cb2d4f550b28eb30861e883434`.

**Code/candidate preparation only. No production vulnerability is certified resolved. No publishing.**

## Exact seven-finding mapping

| Original finding / scanner ID | Severity | Review mitigation and evidence | Production status |
| --- | --- | --- | --- |
| Card Center hidden listing counts — `lov_finding_91179c6fa404aa04` | Critical | `getMissingCardCenter` now uses the authenticated caller for all its reads. Shared `readCollectionAvailability` derives counts from RLS-visible rows and fails on read errors. Book detail, single-card Finder and dashboard wishlist counts were audited and their listing reads also changed to the caller. No listing RLS policy was broadened. Actual mocked Center test verifies public count **1**, rightful-owner draft count **1**, hidden unrelated draft excluded; helper matrix tests anon/unrelated/owner. | Source prepared; application rollout and real RLS verification pending. |
| Suspended administrators grant roles — `lov_finding_035b801399c4d6b1` | Critical | Global server-function middleware revalidates the bearer and authoritative active-account RPC before any signed-in handler, including old helpers reading role rows directly. Retained administrative function helper now uses caller credentials, validated identity and fresh status, never a privileged role query. Candidate strengthens `has_role`, both role mutators and direct role-table mutation gates. Raw **target** owner/admin existence protects hierarchy even when a target is disabled. | Both 0072 and 0074 are unapplied; direct database RPC vulnerability remains. |
| Another user's community likes — `lov_finding_19c20514f0c94aa1` | Warning | Public feed refuses `viewerId` and never queries individual likes; its aggregate post count remains. Separate authenticated endpoint derives the owner from verified context and reads through caller RLS. Candidate revokes anon/table/column SELECT and AND-gates all engagement operations to the row owner/current active account. UI caches likes by account and community. Actual endpoint tests deny viewer substitution and anonymous personal reads. | Source prepared; database privacy and rollout pending. |
| Withdrawn private stream chats — `lov_finding_bd144ee50b03f5aa` | Warning | Candidate makes staff authorization caller-bound and current: stream owner, documented manual moderator, or a moderator corroborated by a current accepted invite/join request **and** current participant row. It tags automatic grants, protects invite identities, and AND-gates message reads/writes. Client rechecks before and after each payload read, uses realtime solely as an invalidation hint, clears cached content while permission is unknown and discards stale account/request completions. Latest 200 messages remain chronological; full history remains stored. | Source prepared; provenance/isolated SQL verification and controlled migration pending. |
| Request-host Stripe return URL — `lov_finding_fe4b04449145a7f5` | Warning | Bazaar and boosts use validated server `PUBLIC_APP_URL`, defaulting to the production canonical, before side effects. Bazaar engine independently validates the origin/order ID. Marketplace/verification/Connect return validators no longer extend trust to the incoming request authority. Exact origin/path/query checks reject credentials, alternate ports, fragments, unexpected destinations and redirect arguments. Existing exact project preview/localhost confirmation is permitted only with `test=true`; arbitrary preview subdomains are not trusted. | Source prepared; no Stripe session created or provider call made; deployed return flow still needs verification. |
| Suspended Bazaar store photos — `lov_finding_17932764bbbaf5bb` | Warning | Preserved existing eight-finding byte proxy: fresh active-store/catalog association checks before serving bytes, no signing/passthrough, no-store responses, recheck after download. Tests verify the same public reference changes from **200 to 404** after suspension. New candidate refuses to proceed without the prior restrictive proxy policy and private bucket. | Prior 0072/rollout still unapplied; existing signed links remain usable until expiry. |
| Former Bazaar team private photos — `lov_finding_72cf47a684155344` | Warning | Preserved current owner/five valid team roles and current row-based membership checks. Existing proxy tests verify the same signed-in reference changes from **200 to 404** on removal and denial when removal occurs during download. Prior SQL restrictive storage gates prevent future reusable links; no public/signed Bazaar issuer remains in Main. | Prior 0072/rollout still unapplied; existing signed links remain usable until expiry. |

Nothing was suppressed, ignored or marked fixed.

## Read-only production evidence

Only schema, function definitions, policy/trigger metadata and the Bazaar bucket's private flag were queried. No account rows, role values, private media, messages, orders, tokens or provider credentials were queried. No SQL was executed by tests or migration tools.

- Listing SELECT policy is rightful `seller_id = auth.uid()` **or** public/unexpired listings excluding draft/private/cancelled auction statuses. Current admin/owner inspection is a separate policy and remains unchanged; counts follow whatever the caller is legitimately permitted to read.
- `community_post_likes` has a public `SELECT USING (true)` policy. Owner-only INSERT/DELETE do not make engagement reads private; both app and candidate address this.
- Current `has_role` checks role-row existence without account status. `is_user_suspended(uuid)` checks active, unexpired suspension rows. New `security_actor_active` and `security_current_staff` helpers were absent from the metadata query: 0072 is still required.
- Current `is_stream_staff` accepts any existing moderator row without checking a current collaboration relationship. Current acceptance triggers create moderator/participant rows and do not revoke authority on invitation removal/status change.
- Moderator schema has `id`, `stream_id`, `host_id`, `mod_user_id`, `mod_username`, `created_at` and **no grant provenance field**. Invites/join requests have host, stream, target, status and response dates; participants have stream/user ownership. No historical row data was inspected to infer manual grants.
- Related bypass found during the source/policy audit: existing participant INSERT allowed self-insertion, and invitees could recycle an accepted invite's status. The candidate AND-gates direct participant insertion to the current host (acceptance triggers remain the legitimate insert path) and only allows nonhost invite responses from pending to accepted/declined. Removed participants cannot revive a stale grant by recreating their row or cycling the old invitation; no new scanner ID was returned for this related path.
- Trigger metadata confirms current invite/join acceptance and verification triggers, plus enabled owner protection. The owner-protection trigger independently examines raw `OLD.role`; it does not depend on a potentially disabled account's `has_role` result.
- Raw-role SECURITY DEFINER function metadata review found `can_see_mod_chat` as an additional authorization path, now active-account gated in the candidate. Other inspected raw-role references were notification routing or audit-role labeling, not privileged grants; these were not rewritten as unrelated work.
- `bazaar-media` is already private. Existing storage team SELECT remains; the prior restrictive proxy policy was not present in this metadata result. Private flag alone cannot invalidate signed links.

## Candidate and exact controlled order

New file: **`release-candidates/security-second/0074_second_security_remediation.sql`**. It is outside registered migration directories, transactional and written to be repeatable; repeatability is **not SQL-execution verified**.

1. Review the prior unchanged `0072_security_eight.sql` and this additive 0074 together. Do not replace, reorder or silently apply WHIP A/B, private Flex, profile-photo or financial candidates.
2. Separately authorize isolated fixture database tests first: apply 0072 then 0074, rerun both in that order, verify active/suspended/disabled owner/admin and hierarchy, direct role mutations, likes anon/owner/unrelated grants, invite acceptance/revocation/deletion, moderator removal, join-request withdrawal, participant removal, realtime/chat reads and current Bazaar roles/media. Test Storage API signing denial and preserved legitimate uploads; retain the prior upload/delete blocker.
3. Inspect count-only historical ownership/provenance prerequisites under separate authorization. The candidate aborts on stream/host disagreements or unknown source values. All existing moderator rows become `legacy_unverified` **once**, not “manual”; current accepted relationships corroborate valid collaborators. Truly manual legacy grants cannot be distinguished safely from deleted-invite orphans using available schema metadata. They require an explicit rightful-host reconfirmation (`reconfirm_stream_moderator`) or legitimate host remove/re-add. Host confirmation capability is available as an authenticated RPC candidate; no confirmation was performed and no new UI was fabricated. This operational reconciliation is a release prerequisite, not a claim that every historical manual moderator stays authorized automatically.
4. In one separately approved controlled database release, enforce **0072 before 0074**. Embedded preflight checks enforce the dependency and preserve all messages, media, user records and audit history. Existing permissive business policies are narrowed with restrictive AND gates, not replaced with service-role listing reads.
5. Only then perform the separately approved application/retained-endpoint rollout. The new global account gate intentionally fails closed if the active-status helper is missing; deploying this code first would make authenticated server functions unavailable. The retained helper must roll out with its three callers. Do not treat code review as production enforcement.
6. Validate real caller/backend/realtime/storage/payment-return behavior, wait out old signed-link TTLs (known Bazaar maximum **3600 seconds**, claims/Stories **600 seconds**, or longer if another issuer is found), and run a fresh scan against the resulting committed/deployed state before any finding closure or publish.

Rollback must not reopen public engagement, unsigned media capabilities, stale collaboration grants or suspended administrative authority. Fix forward while preserving deny gates. No provider/key rotation is authorized or necessary for this source review; copied third-party originals, already downloaded bytes/screenshots and old valid capabilities cannot be revoked by app visibility changes.

## Automated evidence

Focused command:

```text
bunx vitest run src/lib/secondSecurity.test.ts src/lib/streamChatAccess.test.ts src/lib/securityAccount.server.test.ts src/lib/communitySecurity.server.test.ts src/lib/collectionSecurity.server.test.ts src/lib/edgeAccountSecurity.test.ts src/lib/secondCheckout.server.test.ts src/lib/securityEight.test.ts src/lib/securityMedia.server.test.ts src/lib/protectedMedia.test.ts src/lib/ownerFinanceSecurity.test.ts src/lib/stories.test.ts src/lib/retainedContent.test.ts src/lib/groupASecurity.test.ts src/lib/bazaarCheckout.test.ts src/lib/feePolicy.test.ts src/lib/paymentConfirmation.test.ts src/lib/bazaarPrivateTest.test.ts --maxWorkers=2
```

Final observed rerun at **16:55:11 UTC**: **215 tests passed, 0 failed; 18 files; 2.83 seconds**. Earlier run passed 213 tests; two additional regressions cover the related self-rejoin/old-invitation bypass and bounded chronological chat history.

| Suite | Passed |
| --- | ---: |
| secondSecurity | 32 |
| streamChatAccess | 12 |
| securityAccount.server | 9 |
| communitySecurity.server | 5 |
| collectionSecurity.server | 3 |
| edgeAccountSecurity | 7 |
| secondCheckout.server | 3 |
| securityEight | 50 |
| securityMedia.server | 24 |
| protectedMedia | 4 |
| ownerFinanceSecurity | 3 |
| stories | 3 |
| retainedContent | 4 |
| groupASecurity | 17 |
| bazaarCheckout | 13 |
| feePolicy | 14 |
| paymentConfirmation | 7 |
| bazaarPrivateTest | 5 |

Actual server handlers/shared retained helper are exercised with mocked request/auth/database/storage/checkout services. Fixture RLS is a model of observed policy, **not real database authorization proof**. SQL tests assert candidate security contracts without execution. No test emits fixture bearer values or makes external requests.

An intermediate automatic typecheck found the chat client's overly broad RPC interface (`TS2345`); narrowing it to the exact existing RPC signature corrected it. Automatic typecheck/build subsequently reported **build OK**, including **16:54:52 UTC** after the final code/test changes. No redundant manual production build/typecheck was run (the harness performs these automatically). `git diff --check` and candidate parenthesis-balance checks passed; these are not a substitute for SQL parsing/execution.

## Requested scanner results

- Quick backend scan completed in this turn: **no non-dismissed/actionable findings**. Previously user-dismissed findings were not reopened, changed or presented as new vulnerabilities.
- Requested deep scan completed for saved Main **b28c73b917e915cb2d4f550b28eb30861e883434**, not this turn's unsaved remediation. Returned agent report still contains **exactly the original 2 Critical + 5 Warnings**, with the IDs in the table above and report timestamp **16:37:10.340237242Z**. No newly discovered agent findings were returned. App MCP scans returned no findings; dependency scan timestamp remains older, not a freshly rerun dependency test.
- The scanner checks the last saved revision and cannot certify edits made during the same turn. A further scan after this commit/approved enforcement is still required. No finding is marked resolved based on this baseline result.
- Prior eight-finding review remains intact. Its additional owner audit, claim files, purge grants, retained Stories and beta request fixes were not reverted or newly certified by absence from this seven-finding report; their SQL/rollout/real-account gates remain in `docs/security-eight-review.md`.

## Changed files

**29 intentionally changed/added files** from the starting Main revision; one new unapplied candidate and seven new fixture test files. Final commit SHA is read after committing and reported in chat; it is not guessed into its own committed report.

- Candidate/report: `release-candidates/security-second/0074_second_security_remediation.sql`, this report, `roadmap.md`.
- Account authority: `src/lib/securityAccount.server.ts`, `src/start.ts`, `supabase/functions/_shared/auth.ts`, `supabase/functions/generate-hype-post/index.ts`, `supabase/functions/refresh-prices/index.ts`, `supabase/functions/cf-calls/index.ts`.
- RLS availability: `src/lib/collectionAvailability.ts`, `src/lib/collection.functions.ts`.
- Engagement: `src/lib/communityEngagement.ts`, `src/lib/communities.functions.ts`, `src/routes/communities.$slug.tsx`.
- Private chat: `src/lib/streamChatAccess.ts`, `src/routes/live.$id.tsx`.
- Return destinations: `src/lib/checkoutReturnOrigin.ts`, `src/lib/bazaarCheckout.functions.ts`, `src/lib/bazaarCheckout.server.ts`, `src/lib/listingBoosts.functions.ts`, `src/lib/stripe-connect.functions.ts`, `src/lib/checkoutConfirmation.functions.ts`.
- Seven new test files listed first in the suite table. Existing test files were run, not rewritten.

Root AGENTS.md is at its protected user-authored size budget; no existing rules were shortened or changed. Decisions are recorded in this review instead. No registered migrations, generated clients/types, profile controls, WHIP/OBS controls, auction/fee/settlement math or release flags were changed. No package installed, production write, SQL execution, provider/Cloudflare call, secret access, draft acceptance, deployment or publishing occurred.