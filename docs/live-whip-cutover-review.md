# WHIP launch blocker — Main-only review

2026-11-29. **Unapplied, unpublished, production exposure remains.** This turn used repository reads and network-free fixtures only. No connection/query/SQL execution against any database, no actual credential reads, provider calls, input provisioning/revocation or rollout occurred.

## Repository facts and inherited production facts

- Registered creation of `live_stream_credentials` has `stream_id` PK/FK → `live_streams.id`, nullable RTMPS/input/key fields and owner policies derived from `live_streams.seller_id`; it does **not** add private WHIP. Main already requests/writes private WHIP, so deploying it before additive schema is unsafe.
- Earlier authorized metadata/count-only reviews reported 61 public WHIP rows, 60 corresponding private rows (one orphan), no genuine live/paused WHIP rows, table-level anonymous SELECT and public `live_streams` realtime publication. These facts were **not rechecked this turn**.
- OBS schema explicitly grants admins/platform owners SELECT on full profiles. Owner-only behavior cannot be established by a client `.eq(user_id)` alone. Phase A removes the named exception and intersects every permissive policy with an owner-only restrictive boundary.
- The latest registered bidder trigger body still mentions three public credential columns removed by a later migration, plus WHIP. The old combined candidate also retained these references, overwrote conflicting private values, aborted on the orphan, and was not rerunnable. It is now a refusal-only superseded file.
- No registered WHIP-dependent view was identified in the earlier review. Current deployed views/RPC definitions/grants/publications cannot be established from repository history alone. Phase B refuses unknown function references and uses DROP RESTRICT for dependent objects.

## Main changes

- Preserve existing public/private provisioning helpers: public `live_streams` writes contain HLS only; browser/OBS/Flex publishing material goes to owner-private credential storage. No old-public-field fallback.
- Replace the remaining homepage Flex wildcard read with the shared public safe projection. Public realtime state strips incoming ingest credentials; this does **not** prevent on-wire exposure while the database column remains.
- Stream owner credential reads share an explicit matching-session boundary. Studio and live-room asynchronous loads reject stale sessions; live-room resets on viewer/room changes. OBS profile loading clears saved material on account changes.
- Provisioning endpoint checks two zero-row private-storage projections before provider creation and returns a fixed blocker if storage/schema is unavailable. Auth runs first; successful credential responses are creator-only and `Cache-Control: no-store`. This endpoint change itself is **not deployed**.
- WHIP browser failures no longer expose remote bodies or network exception messages. Session cleanup URLs must match the publishing origin. Provision/cleanup helpers no longer propagate arbitrary credential-bearing errors.
- OBS retains its publishing URL in the owner-only OBS profile, but new OBS stream credential rows do not activate a competing browser publisher. Browser/Flex creation still saves private WHIP normally; camera rescue still provisions a separate private input.
- Public HLS fields and viewer access are unchanged. No fees, auction winners, settlement, profiles or unrelated polish changed.

## Required order and separate approvals

1. **Preparation approval only (this turn):** review Main and unapplied candidates; run focused in-memory/fully mocked tests. No migration journal edits.
2. **Separately authorized isolated SQL validation:** execute actual A/B on a disposable database with the approved schema, JWT/RLS/PostgREST/realtime role matrix. Current fixture model and text-contract tests are not SQL-engine proof.
3. **Separate production phase A approval:** stop provisioning during reconciliation, take a reviewed protected backup, reconcile actual migration history and inspect metadata/counts only. Run `0069A_private_whip_backfill.sql` transactionally. It locks sources/credentials/profiles; verifies PK/FK, nullable insert requirements, canonical seller ownership and private publication absence; adds private WHIP; creates the orphan row; fills NULLs only; rejects conflicts and reconciles exactly 61 sources; applies owner-only stream/OBS access. The public source is **not cleared**. A rerun before B is idempotent; A after source retirement deliberately refuses.
4. **Separate app/endpoint rollout approval:** only after committed A/schema cache readiness. Verify browser, OBS, Flex and camera-switch private writes/owner readback with approved tests; public viewers must get HLS but no publishing material. Drain older clients, retire old deployed writers and confirm no public-column consumers. The source still exposes historical values until B.
5. **Separate phase B approval:** fresh count/ownership/realtime/dependency checks and zero genuine active/paused hosts. Inside B's transaction the authorized operator must explicitly attest `pullbid.whip_app_cutover_reviewed = 'private-whip-only-v1'`; the file never sets it automatically. The attestation is a human release prerequisite, not proof that SQL can inspect deployed code. B also requires A's reconciliation marker and 61 exact copies. It accepts only the exact registered reviewed trigger body, removes credential assignment lines for retired columns while preserving all other guards/attributes/HLS, and drops public WHIP with RESTRICT. A changed trigger (including another separately approved auction candidate) blocks B until its exact safe edit is reviewed. B rerun after retirement is a guarded no-op.
6. **Separate provider incident-response approval:** evaluate and disable/rotate historical publishing inputs. Database copying/column removal does **not** invalidate previously copied WHIP URLs. Repository code supports owner-verified input disable; actual input inventory, ownership, enablement and whether disable fully revokes old URLs were not verified. Provider-supported rotation/deletion and recording impacts need separate review. Never infer provider revocation from SQL success.

## Preservation, rollback and limitations

- Do not null/drop the public source before every one of the 61 historical values has an exact private copy with a unique rightful seller. No secrets appear in assertions/output. Different inventory, ambiguous owners, unknown required insert columns or conflicting existing private values abort A.
- Transaction errors roll back each phase's changes. A leaves public values intact and should be retained if app rollout fails; reverting the new private field risks destroying the preserved orphan. Never restore broad OBS admin credential access as a routine rollback.
- Post-commit B rollback must keep private storage authoritative and use compatible application code. Recreating/populating public WHIP would reopen the incident and is **not** an acceptable automatic rollback. Retain a reviewed private backup; no destructive rollback SQL is supplied.
- The A comment marker is a release receipt, not a security boundary. B rechecks data and dependencies; a privileged operator can change schema/policies, so fresh separately approved RLS/grant/publication review is mandatory.
- Current production definitions, counts, canonical profile existence for the orphan, additional defaults/constraints/triggers, schema cache, effective staff/BYPASSRLS grants, views/RPC JSON output, and on-wire realtime payloads remain unverified in this turn. Candidates fail on known incompatible contracts rather than guessing.
- Public viewers are not protected by Main code alone while the public WHIP column is still readable. **No claim is made that the 61 production secrets are now protected.**

## Current verification

Focused commands (all use existing packages, maximum two workers):

```text
bunx vitest run src/lib/liveStreamAccess.test.ts src/lib/liveProvisioning.test.ts src/lib/whipTransport.test.ts --maxWorkers=2
bunx vitest run --config release-candidates/live-whip-security/tests/vitest.config.ts
```

- Owner/session/public projection/realtime state tests: **11 passed**.
- Provisioning/private-public separation/OBS non-competing publisher/compensation/error tests: **9 passed**.
- WHIP upstream-body/network-error/cleanup-origin transport tests: **5 passed**.
- Preservation/order fixture model and SQL text contracts: **18 passed**.
- Fully mocked endpoint/preflight and newly provisioned public/private writes: **5 passed**.
- Total last focused run: **48 passed, 5 files; 0 failures**. Fixtures are synthetic and contain no real credentials; no network/database/provider call is performed by these tests.
- Initial fixture-only failures (table-driven owner-array shape and incorrect mock import path) were corrected and passed on rerun. Automatic typechecking caught an incomplete synthetic Response cast; it was corrected, all 48 focused tests passed again, and the latest automatic compilation/typechecking reported **build OK at 14:40:39 UTC**.
- No manual build/typecheck, broad suite, SQL runner or real backend/media/browser flow was run. Actual SQL policy enforcement, provider behavior and two-device HLS/WHIP playback remain explicit release blockers; unexpected credential constraints/triggers also block A before writing values, rather than relying on row-error details that could expose material.

## Changed files

Application and focused tests:

```text
src/hooks/useStudio.ts
src/lib/liveStreamAccess.ts
src/lib/liveStreamAccess.test.ts
src/lib/liveProvisioning.ts
src/lib/liveProvisioning.test.ts
src/lib/whipTransport.ts
src/lib/whipTransport.test.ts
src/routes/index.tsx
src/routes/live.$id.tsx
src/routes/obs-hub.tsx
src/routes/studio.$id.tsx
supabase/functions/create-stream-input/index.ts
supabase/functions/create-stream-input/storage-contract.ts
```

Unapplied review-only SQL and network-free tests:

```text
release-candidates/live-whip-security/0069_live_stream_whip_privacy.sql (superseded refusal)
release-candidates/live-whip-security/0069A_private_whip_backfill.sql
release-candidates/live-whip-security/0069B_public_whip_retirement.sql
release-candidates/live-whip-security/tests/backfill.fixture.ts
release-candidates/live-whip-security/tests/backfill.test.ts
release-candidates/live-whip-security/tests/provisioning.test.ts
release-candidates/live-whip-security/tests/vitest.config.ts
```

Audit/work tracking: `docs/live-whip-cutover-review.md`, `docs/live-obs-security-review.md`, `roadmap.md`, `src/lib/AGENTS.md` (root rule file was already at its size budget; the relevant directory holds the new technical rule). Generated schema/client files and registered migration directories are unchanged.