# Eight-finding security cutover — Main review only

Date: November 29, 2026. **Unapplied, unpublished. Production is not certified fixed.**

## Evidence and exact mapping

The current scanner report was read without suppressing or marking any finding fixed. Production inspection used SELECT-only schema, function definitions, ACLs, policies, trigger and bucket metadata; no account, media, order, credential or secret values were requested.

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

## One proposed production batch, separate authorization required

Candidate: `release-candidates/security-eight/0072_security_eight.sql` — **not** in either registered migration directory and never executed here.

1. Review this consolidated diff and the existing WHIP/OBS cutover documents independently. This candidate does not apply, replace or authorize WHIP A/B, private Flex, payments or provider work.
2. Separately authorize an isolated SQL/RLS test run first. This turn explicitly prohibited executing SQL against **any** database, so actual migration execution, rollback and repeat application are not verified.
3. Recheck production prerequisite metadata immediately before the separately approved batch. Missing tables/columns/functions, owner protection or private buckets abort the transaction; no guessing or automatic bucket changes.
4. In an owner-approved maintenance window, apply the one candidate through the managed migration process, then perform the approved application rollout **once**. New authenticated media/audit/review code fails closed if `security_actor_active` is unavailable; old signers fail after the restrictive policy, so do not treat the interval as uninterrupted media availability.
5. Verify real anonymous/participant/member/current/demoted/suspended roles, active catalog and uploader workflows after the controlled rollout; wait out every old bearer capability before declaring the media findings closed. The known old lifetime is **3600 seconds** for Bazaar, **600 seconds** for claims/Stories. If another issuer or older longer TTL is discovered, use that greater deadline. No key rotation, provider calls or input revocation is authorized by this document.

The SQL is written to be repeatable (`CREATE OR REPLACE`, `DROP POLICY IF EXISTS`, explicit REVOKE/GRANT), transactional and non-data-destructive. Preflight/postconditions are embedded. Repeatability and rollback are **source/contract reviewed, not executed SQL evidence**. Do not roll back to permissive media reads, public purge or unsafe role management; fix forward while keeping media denied.

## Focused verification

Command: `bunx vitest run src/lib/securityEight.test.ts src/lib/securityMedia.server.test.ts src/lib/protectedMedia.test.ts src/lib/ownerFinanceSecurity.test.ts src/lib/stories.test.ts src/lib/retainedContent.test.ts --maxWorkers=2`.

Result: **83 tests passed across six files**. These test pure rules, actual media handler with mocked auth/database/storage, same-reference revocation, removal during storage latency, audited retained-media failures, anonymous denial, owner/participant/team/staff matrix, upload-path boundaries, account-switch response denial, beta response equivalence, literal audit bounds and unapplied SQL contracts. No database connections, SQL execution or external requests occurred. Automatic compilation/typecheck reported **build OK** after the last code edits; no manual broad build/test suite was run.

## Limitations and required release verification

- Production findings remain active until the approved migration/application cutover and old capability expiry. Private bucket flags and a code commit do not revoke existing signed URLs.
- Bytes already downloaded, screenshots, open local blobs and third-party supplier originals cannot be revoked. Future application requests are the enforced boundary. Browser blobs are not server authorization grants; they are cleared/revoked on account/source change and unmount.
- Supplier image requests are exact catalog-associated HTTPS only, with a CJ/Shopify host allowlist, no credentials/custom ports/query tokens/redirects, and fresh eligibility checks. Previously copied public supplier-origin URLs cannot be made private by PullBid Live. Unrecognized/redirecting/query-bearing supplier assets fail closed; their inventory/host compatibility was not inspected in production.
- Existing historical media locators/object ownership, actual storage responses, all issuer TTLs, policy execution, concurrent role transactions and real-account phone/video/media behavior require separately approved verification. Canonical evidence paths are uploader/order scoped; legacy noncanonical evidence remains stored but denied pending a reviewed binding correction. No media was deleted.
- Ordinary owner archive/highlights remain distinct from retained staff review; retention expiry denies access, it does not physically purge files or assert an automatic 90-day deletion service exists.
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