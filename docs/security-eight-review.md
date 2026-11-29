# Eight-finding security cutover — Main review only

Date: November 29, 2026. **Unapplied, unpublished. Production is not certified fixed.**

## Evidence and exact mapping

The initial implementation read the scanner report without suppressing or marking any finding fixed. This finalization rechecked the saved source and production SELECT-only schema, function definitions, ACLs, policies, trigger and bucket metadata; no account, media, order, credential or secret values were requested. No scanner was rerun and no finding was marked resolved.

| Finding / scanner internal ID | Confirmed boundary and mitigation |
| --- | --- |
| 1. Suspended administrator grants roles — `lov_finding_035b801399c4d6b1` | Current definers check `has_role` but not suspension. Candidate replaces both role RPCs: caller-derived current account status, authoritative role rows, role/suspension serialization, protected owner and administrator hierarchy. Auth account `banned_until`/`deleted_at` and `is_user_suspended` are checked at execution. |
| 2. Owner audit filter widening — `lov_finding_01a73ef84f276924` | Raw OR interpolation was present. Audit now quotes PostgREST operands, escapes SQL LIKE `%`, `_`, backslashes, rejects the `*` wildcard alias/control characters, retains owner-only authorization, checks current account status, and bounds both dates. Default 30 days, maximum 366 days; existing validated maximum 500 rows, default 200. Larger historical audits must be split into periods. No commission/settlement calculation changed. |
| 3. Suspended Bazaar store photos — `lov_finding_17932764bbbaf5bb` | Public signer issued one-hour bearer links. Shared image caller now requests bytes through the same-origin authorization endpoint, checks current store status and current catalog association on every read, and rechecks before releasing bytes. No signed-link cache or external URL passthrough. Suspended stores deny public and private media. |
| 4. Former administrator claim files — `lov_finding_23a51901935f8f7d` | Evidence signer issued ten-minute links, allowed uploader independently and even allowed staff with no matching record. Requests now use evidence UUIDs, require an evidence→claim→order relationship, canonical uploader/order path, and current claimant/buyer/seller or current owner/admin. Moderator is not silently granted financial claim access. Storage signing is AND-blocked in the candidate. |
| 5. Public destructive purge — `lov_finding_42b76906731854e0` | Production function ACL includes PUBLIC, anon and authenticated. Candidate explicitly revokes EXECUTE from all three, preserves service-role maintenance access, and asserts the resulting grants. Browser purge action removed. No log rows were deleted. |
| 6. Former staff retained Stories — `lov_finding_5f515de0056bf27a` | Staff handler issued ten-minute links. Retained media now requires fresh owner/admin/moderator authority, current active account, a review reason and checked audit insertion; deleted content requires a future `retain_until`. Normal Stories enforce owner/privacy/expiry/highlights/moderation/block checks. No deleted Story is available through the ordinary owner archive. |
| 7. Former Bazaar members private photos — `lov_finding_72cf47a684155344` | Storage policy used current membership but already-issued links remained reusable for an hour. Future byte requests derive membership from the current row, not historical uploader identity/cache. Owner and all five valid store roles retain private preview access in nonsuspended stores; draft preview stays functional. Global owner/admin review remains an explicit, freshly checked existing permission, never a retained signed link. |
| 8. Beta applicant enumeration — `lov_finding_74a050d6b06dd938` | Exact scanner issue is the existing protected public endpoint's distinct email-duplicate 429, not an existing anon SELECT policy: current RLS has authenticated admin/owner SELECT only, but anon has broad table grants. Endpoint now gives the same 200 `{ok:true}` for new, duplicate and throttled valid requests, preserves Turnstile and email/network limits, fails closed on read failures, and never logs applicant/provider errors. Candidate revokes PUBLIC/anon table and individual-column access and authenticated direct INSERT; current admin/owner review is AND-gated. |

## Confirmed production metadata

- `bazaar-media`, `stories`, `insurance-evidence` buckets are already **private**. No bucket settings are changed by this candidate.
- Storage objects and the inspected user-role/suspension/Story/Bazaar/beta/evidence tables have RLS enabled.
- `trg_protect_owner_role` exists and is enabled.
- Bazaar membership has `store_id`, `user_id`, `role` and no separate active/expiry column; current membership means a currently existing row. Store owner remains an independent rightful owner.
- Claim/evidence/order ownership columns and Story deletion/retention/expiry columns match the proposal. `story_is_highlighted` takes `_story_id uuid`.
- `auth.users` has the account-status columns used by the caller-status helper. No auth records were read.
- Beta has broad table ACLs but no anon SELECT policy and no individual-column ACLs. The proposal revokes both privilege forms defensively.
- Finalization rechecked `bazaar_store_role_in(uuid,uuid,text[])`, `can_view_story(uuid,text,uuid)`, `story_is_highlighted(uuid)` and both existing role RPC signatures. Store ownership is independently allowed by the helper; team roles are constrained to owner/admin/catalog/fulfillment/viewer and membership is unique per store/user. Role rows have `UNIQUE (user_id, role)`.
- Existing permissive storage policies are `Bazaar staff upload own media` (INSERT: owner/admin/catalog plus caller's upload folder) and `Bazaar uploader deletes own media` (DELETE: caller's upload folder). Candidate preserves both and adds current-account/team/nonsuspended-store restrictions, without widening uploader ownership or granting mutation to fulfillment/viewer or unrelated global administrators. Both policy names/commands are now preflighted.
- Finalization verified all new preflight column names, including evidence uploader, membership store binding, Story privacy/moderation, catalog/supplier associations, bidirectional block columns and retained-review audit columns. Missing requirements abort rather than guessing; no application records or storage object paths were queried.

## One proposed production batch, separate authorization required

Candidate: `release-candidates/security-eight/0072_security_eight.sql` — **not** in either registered migration directory and never executed here.

1. Review this consolidated diff and the existing WHIP/OBS cutover documents independently. This candidate does not apply, replace or authorize WHIP A/B, private Flex, payments or provider work.
2. Separately authorize an isolated SQL/RLS/Storage API test run first. Only read-only production metadata queries were authorized here; no candidate or fixture SQL was executed. Verify first and second application, grants, RPC hierarchy, public/current/former/suspended role matrix, and upload/delete behavior before approving the production batch. A failing Storage API deletion contract is a release blocker, not permission to reopen protected SELECT.
3. Recheck production prerequisite metadata immediately before the separately approved batch. Missing tables/columns/functions, owner protection or private buckets abort the transaction; no guessing or automatic bucket changes.
4. In an owner-approved maintenance window, apply the one candidate through the managed migration process, then perform the approved application rollout **once**. New authenticated media/audit/review code fails closed if `security_actor_active` is unavailable; old signers fail after the restrictive policy, so do not treat the interval as uninterrupted media availability.
5. Verify real anonymous/participant/member/current/demoted/suspended roles, active catalog and uploader workflows after the controlled rollout; wait out every old bearer capability before declaring the media findings closed. The known old lifetime is **3600 seconds** for Bazaar, **600 seconds** for claims/Stories. If another issuer or older longer TTL is discovered, use that greater deadline. No key rotation, provider calls or input revocation is authorized by this document.

The SQL is written to be repeatable (`CREATE OR REPLACE`, `DROP POLICY IF EXISTS`, explicit REVOKE/GRANT), transactional and non-data-destructive. Preflight/postconditions are embedded. Repeatability and rollback are **source/contract reviewed, not executed SQL evidence**. Do not roll back to permissive media reads, public purge or unsafe role management; fix forward while keeping media denied.

## Focused verification

Command: `bunx vitest run src/lib/securityEight.test.ts src/lib/securityMedia.server.test.ts src/lib/protectedMedia.test.ts src/lib/ownerFinanceSecurity.test.ts src/lib/stories.test.ts src/lib/retainedContent.test.ts --maxWorkers=2`.

Initial baseline: **83 passed, six files** at 16:17:53 UTC. Final observed rerun at **16:20:18 UTC: 88 passed, six files; zero failed; 955ms**:

```text
securityEight.test.ts          50 passed
securityMedia.server.test.ts  24 passed
protectedMedia.test.ts         4 passed
ownerFinanceSecurity.test.ts   3 passed
stories.test.ts                3 passed
retainedContent.test.ts        4 passed
Test Files  6 passed (6)
Tests      88 passed (88)
```

These test pure rules, actual media handler with mocked auth/database/storage, same-reference revocation, removal during storage latency, audited retained-media failures, anonymous denial, owner/participant/team/staff matrix, upload-path boundaries, account-switch response denial, beta response equivalence, literal audit bounds and unapplied SQL contracts. Added regressions cover complete migration prerequisites, preserved mutation policies, protected-bucket capability issuers, absence of app purge calls, public supplier image success and redirect denial. No test connected to a database, executed SQL or made external requests.

Automatic validation initially found `TS2345` at `securityEight.test.ts:155` (recursive directory entries inferred as string/buffer). Explicit UTF-8 directory encoding fixed it. The subsequent automatic **typecheck/build log at 16:20:06 UTC reports `build OK`**. This is the observed harness result, not a claimed manual production-bundle run; platform instructions prohibit redundant manual builds/typechecks. No standalone production-build command/output was produced. `git diff --check` also passed.

## Final caller and policy audit

- Source search across all application and retained Edge Function source found **zero** `createSignedUrl`, `createSignedUrls` or `getPublicUrl` issuers for `stories`, `bazaar-media` or `insurance-evidence`, including nearby variable-chain checks. The two remaining evidence signers use **different**, out-of-scope buckets (`dispute-evidence` and `moderation-evidence`); they were not rewritten or represented as reviewed fixes.
- Story rails, highlights, hub/discover, full-screen viewer and Story archive use `signStories` → `mediaReference` → `ProtectedImage`/`ProtectedVideo`. Owner content archive and staff retained review return references, not storage capabilities. Story composer and claim form upload to private storage; those uploads do not issue playback URLs.
- Bazaar catalog, store/product/detail/cart, dashboard/editor, Discover and admin supplier/preview images use shared `BazaarImage` → `ProtectedImage` → `fetchProtectedMedia`. `signPublicBazaarMedia` is a reference-only compatibility wrapper, not a signer. Catalog supplier originals remain identifiers but are never directly rendered/fetched by these media callers.
- Claim signer compatibility returns an evidence-ID proxy reference; `admin.insurance-claims.tsx` downloads through `fetchProtectedMedia`, which attaches the current session and rejects account-switch completion. Protected component blobs are revoked on account/source change and unmount.
- **Zero application RPC calls** to `purge_old_perf_data`; its generated type declaration is not a caller. The source guard excludes generated types and tests and remains in the focused suite.
- Corrected supplier proxy fetch from unsupported Worker `redirect: "error"` to `redirect: "manual"`; redirects still deny and never reveal/follow their destination. Public approved catalog playback remains possible without a credential or reusable storage URL.
- Static SQL review checked transaction/dollar-quote structure, function signatures/search paths, existing named arguments/return types, explicit privilege revokes, idempotent replacement/drop-create policies, uniqueness, and restrictive **AND** semantics. No permissive protected-read exception was introduced. This is **not** SQL parser/execution/transaction-concurrency proof.

### Exact finding-to-file/statement map

| Finding | Mitigation location |
| --- | --- |
| 1 | `0072_security_eight.sql`: `security_actor_active`, `admin_assign_role`, `admin_remove_role`, caller/role/suspension locks and owner/admin hierarchy guards. |
| 2 | `src/lib/orderAuditSecurity.ts`: `auditRange`/`orderAuditFilter`; `src/lib/owner-finance.functions.ts`: owner authorization, bounded period and maximum 500-row read. |
| 3 | `src/lib/securityMedia.server.ts`: `authorizeMedia` Bazaar association/status checks and post-fetch reauthorization; `src/components/bazaar/BazaarImage.tsx`; SQL `Protected media must use authorization proxy`. |
| 4 | `src/lib/insurance.functions.ts`: evidence-ID reference; `src/routes/admin.insurance-claims.tsx`: protected download; `securityMedia.server.ts`: claimant/order parties/current staff; SQL `security_claim_participant` and restrictive evidence SELECT. |
| 5 | SQL `REVOKE EXECUTE ON FUNCTION public.purge_old_perf_data() FROM PUBLIC,anon,authenticated` / service-role grant; `src/routes/admin_.performance.tsx`: browser purge removed. |
| 6 | `src/lib/retainedContent.functions.ts`, `src/lib/contentArchive.functions.ts`, `src/lib/stories.ts`, protected Story callers; `securityMedia.server.ts`/`securityMediaPolicy.ts`: current staff, audited reason, retention/privacy/expiry/block authorization; SQL proxy gate/retained-file DELETE gate. |
| 7 | `securityMedia.server.ts`/`securityMediaPolicy.ts`: current owner/membership, no cached role authorization; SQL `Bazaar mutations require current team` plus protected read gate. |
| 8 | `src/routes/api/public/beta-request.ts`, `src/lib/betaRequestSecurity.ts`: protected submission/equivalent responses; SQL table/column privilege revocation and `Beta review requires current staff`. |

## Limitations and required release verification

- Production findings remain active until the approved migration/application cutover and old capability expiry. Private bucket flags and a code commit do not revoke existing signed URLs.
- Bytes already downloaded, screenshots, open local blobs and third-party supplier originals cannot be revoked. Future application requests are the enforced boundary. Browser blobs are not server authorization grants; they are cleared/revoked on account/source change and unmount.
- Supplier image requests are exact catalog-associated HTTPS only, with a CJ/Shopify host allowlist, no credentials/custom ports/query tokens/redirects, and fresh eligibility checks. Previously copied public supplier-origin URLs cannot be made private by PullBid Live. Unrecognized/redirecting/query-bearing supplier assets fail closed; their inventory/host compatibility was not inspected in production.
- Existing historical media locators/object ownership, actual storage responses, all issuer TTLs, policy execution, concurrent role transactions and real-account phone/video/media behavior require separately approved verification. Canonical evidence paths are uploader/order scoped; legacy noncanonical evidence remains stored but denied pending a reviewed binding correction. No media was deleted.
- Ordinary owner archive/highlights remain distinct from retained staff review; retention expiry denies access, it does not physically purge files or assert an automatic 90-day deletion service exists.
- **Storage mutation release check:** existing SQL INSERT/DELETE permission formulas are preserved/narrowed, but actual Storage API removal may depend on SELECT, which intentionally remains denied for all protected buckets. No Bazaar physical-file removal caller exists in current app source (editor removes the product reference only). Do not certify Storage API deletion compatibility until isolated verification; if it needs SELECT, implement a separately reviewed freshly authorized server mutation path rather than a reusable-read exception. Story composer's attempted cleanup of an unlinked rejected upload is also denied by the retained-file gate; the rejected file remains private and stored. Neither physical deletion nor cleanup was attempted here.
- No production writes/policies/grants/bucket changes, provider calls, secrets access, deploy, publish, draft acceptance or scanner suppression occurred. WHIP Stages 1/2 and all auction/retail/billing behavior remain unchanged.

## Changed files

- Candidate: `release-candidates/security-eight/0072_security_eight.sql`.
- Shared authorization/transport: `src/lib/securityMediaPolicy.ts`, `src/lib/securityMedia.server.ts`, `src/lib/protectedMedia.ts`, `src/components/ProtectedMedia.tsx`, `src/routes/api/secure-media.ts`.
- Audit/beta: `src/lib/orderAuditSecurity.ts`, `src/lib/owner-finance.functions.ts`, `src/lib/betaRequestSecurity.ts`, `src/routes/api/public/beta-request.ts`.
- Bazaar/claims: `src/lib/bazaarMedia.functions.ts`, `src/components/bazaar/BazaarImage.tsx`, `src/routes/admin.bazaar-suppliers.tsx`, `src/routes/bazaar.products.$id.tsx`, `src/lib/insurance.functions.ts`, `src/routes/admin.insurance-claims.tsx`.
- Stories/retained: `src/lib/stories.ts`, `src/lib/contentArchive.functions.ts`, `src/lib/retainedContent.functions.ts`, `src/components/StoryComposer.tsx`, `src/components/StoryViewer.tsx`, `src/components/StoryHighlights.tsx`, `src/components/admin/AdminRetainedContent.tsx`, `src/routes/stories.tsx`, `src/routes/stories_.archive.tsx`, `src/routes/archive.tsx`.
- Purge UI: `src/routes/admin_.performance.tsx`.
- New tests: `src/lib/securityEight.test.ts`, `src/lib/securityMedia.server.test.ts`, `src/lib/protectedMedia.test.ts`, `src/lib/ownerFinanceSecurity.test.ts`; existing Story/retained tests were run, not modified.
- Documentation: this file, `roadmap.md`, `src/lib/AGENTS.md`; generated `src/routeTree.gen.ts` regenerated automatically for the new endpoint (not hand-edited).

The later profile/mobile request is tracked separately and must not revert this security batch.

## Finalization commit scope

Requested reference: `96415dfc81228b843ce273a89efabe3df3cf436f`. Actual clean Main at turn start: `1e963ca8de0ddb13e564a17409f5af6a0baf8edb`, with security review `aa635716` and profile/mobile work already committed after that reference. Rewriting/amending those commits would violate the preserve-current-Main requirement; **one additional consolidated commit is necessary**. It contains exactly six intentionally changed files:

1. `release-candidates/security-eight/0072_security_eight.sql`
2. `src/lib/securityMedia.server.ts`
3. `src/lib/securityEight.test.ts`
4. `src/lib/securityMedia.server.test.ts`
5. `docs/security-eight-review.md`
6. `roadmap.md`

All existing security code stays in Main; no profile, WHIP/OBS, registered migration, release flag or production state was changed. Final commit SHA is reported from `git rev-parse HEAD` in the completion message, not guessed in advance.