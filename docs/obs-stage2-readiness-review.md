# Stage 2 — OBS and broadcast lifecycle reliability

2026-11-29. Main source review only, based on Stage 1 commit `031683c3c3cdf9bc352897b0c9595aed8adcbceb`.

**No database connection or SQL execution, migration registration/application, actual secret access, provider API call, provisioning/rotation/deletion, publication or deployment occurred.** Tests use synthetic in-memory rows, injected operations and mocked HTTP responses only. Existing production exposure is unchanged.

## Changes

- **Owner profile/settings:** authenticated server functions derive the profile owner from verified session context, filter every query/write to that owner and reject wrong-owner results. No admin-role exception is used by these functions. Account changes clear the visible profile/key, draft title, pending launch and settings confirmation state; late owner responses are ignored.
- **Confirmed defaults:** write only allowlisted default fields, then separately read them back and compare the exact requested values. Missing/wrong-owner rows, write errors, read errors and changed values fail closed. The UI keeps last verified settings; title editing uses a distinct unsaved draft. Only successful readback replaces saved settings. An uncertain write is not falsely described as rolled back—users are told to refresh before retrying.
- **Actual OBS gate:** new OBS rooms start scheduled/inactive; a client status hint cannot stamp them LIVE. `activateOwnObsStream` verifies the session owner and private stream input, excludes browser WHIP publishers, performs a fresh authenticated status probe, rereads ownership/input/status, and updates only the expected prior status with checked row readback. Existing stream start time is retained on resume. This serves both OBS Hub and dedicated Sell-created OBS streams.
- **Provider contract:** status confirms only explicit successful provider responses for the exact expected input, with enabled input and connected/reconnected plus `isInput:true`. Unknown/disabled/wrong-input/malformed/failed responses do not confirm connected. Ownership is checked before and after the provider read. Responses are no-store and contain only enumerated state, owner-only input identifier and finite numeric metrics; raw state strings, provider codes, credential objects and bodies are not forwarded.
- **Polling:** account/input/run invalidation ignores stale responses; probes have an eight-second acceptance deadline. Retry attempts are capped at 30; exponential delays cap at 10 seconds and validated provider rate-limit hints at 30 seconds. Connecting, connected, reconnecting, disconnected, unavailable and error states are explicit. 429/5xx and transport failures retry within these bounds and never trigger activation; terminal mismatch/disconnect/error stops. Authentication has a bounded acceptance deadline; each endpoint transport has an eight-second timeout.
- **Rotation:** remove the second-input “replacement” action rather than presenting it as key rotation. The button is disabled with a fixed explanation. The provisioning endpoint rejects rotation/replacement flags and unknown operations before any provider/database lookup; it does not simulate success.
- **Publisher exclusivity:** new Sell OBS rows, like OBS Hub, keep WHIP out of the stream publisher row. Private WHIP remains only for browser publishers. Reusing saved OBS-profile inputs for browser launch and OBS-to-browser rescue are disabled until a verified handoff exists. Browser activation writes in Studio/live room require the prior state still be scheduled and a returned matching row, preventing late camera connection from reopening a paused/ended room.
- **Private ZIP:** download rereads the signed-in owner's profile and rechecks the active account before dispatch. The builder rejects wrong-owner/missing/invalid credentials, credential-bearing server URLs and profile-name/control-character injection; archive entries are the three expected root files with CRC/central-directory validation. Only private `service.json` contains the RTMPS settings/key; no WHIP is exported, and filenames/README/basic.ini do not contain the key. Download errors are fixed messages and blob URL revocation is deferred.
- **Preserved scope:** no auction rules, billing/fees, Marketplace/PB Store/PB Bazaar behavior or profile polish changed. No generated client/schema file or registered migration was edited.

## Exact changed files

```text
src/lib/obsConnection.ts
src/lib/obsConnection.test.ts
src/lib/obsLifecycle.ts
src/lib/obsLifecycle.test.ts
src/lib/obsHub.functions.ts
src/lib/obsProfile.ts
src/lib/obsProfile.test.ts
src/lib/AGENTS.md
src/routes/obs-hub.tsx
src/routes/live.$id.tsx
src/routes/studio.$id.tsx
src/routes/sell.tsx
supabase/functions/_shared/obsStatus.ts
supabase/functions/obs-status/index.ts
supabase/functions/create-stream-input/index.ts
scripts/tests/obs-lifecycle/endpoints.test.ts
scripts/tests/obs-lifecycle/vitest.config.ts
docs/obs-stage2-readiness-review.md
roadmap.md
```

## Focused verification

```text
bunx vitest run src/lib/obsConnection.test.ts src/lib/obsLifecycle.test.ts src/lib/obsProfile.test.ts src/lib/liveProvisioning.test.ts --maxWorkers=2
bunx vitest run --config scripts/tests/obs-lifecycle/vitest.config.ts
```

Exact focused results: **71 passed across 5 files; zero remaining failures**:

- `src/lib/obsConnection.test.ts`: 7 status-mapping/expected-input/backoff tests.
- `src/lib/obsLifecycle.test.ts`: 26 owner/readback/activation/start-time/stale-response/timeout/disabled-rotation tests.
- `src/lib/obsProfile.test.ts`: 11 owner/archive/CRC/central-directory/injection/secret-safety tests.
- `src/lib/liveProvisioning.test.ts`: 9 existing focused provisioning/OBS-vs-browser separation/compensation/error-redaction regressions.
- `scripts/tests/obs-lifecycle/endpoints.test.ts`: 18 mocked authenticated status, owner denial, provider errors, ownership removal, timeout and no-side-effect rotation tests.

Initial automatic typechecking found an unsafe private-row cast and a missing owner ZIP export; both were corrected. An endpoint fixture's beforeEach accidentally returned a mock as a cleanup hook, causing the intentional never-resolving auth mock to hang teardown; corrected to return nothing, and all 18 endpoint tests passed. Latest observed automatic compilation/typechecking: **build OK at 14:56:28 UTC**. No manual build/typecheck or broad suite was run. Fixture secrets are never printed: content comparisons use boolean assertions rather than dumping archive/service/provider objects. No screenshots containing credentials are taken.

## Remaining release blockers and limitations

1. **Stage 1 storage/cutover remains unapplied:** production schema/counts/grants were not rechecked. Earlier metadata review reported missing private WHIP and 61 public WHIP values. New stream setup/activation fails closed without the private field. Stage 1 A → approved app/endpoint cutover → B still requires separate approvals and isolated SQL validation. Main alone does not protect those historical production values.
2. **Owner-only database enforcement:** these server functions are owner-scoped, but existing base-table grants/policies (including OBS admin read exceptions) cannot be certified or changed this turn. Stage 1's unapplied restrictive owner policies and separately approved RLS/PostgREST tests remain prerequisites.
3. **Same-input rotation/handoff:** no reviewed provider contract confirms safe same-input key rotation, post-rotation readback, ownership continuity and old-publisher cleanup. Rotation and OBS/browser input handoff therefore stay disabled; no second input is created to fake either action. Normal new input creation retains its existing ownership metadata and compensation path, but real failed-cleanup recovery is not certified here.
4. **Concurrent/ambiguous writes:** server snapshot checks and conditional status updates are code safeguards, not a database-atomic input/status authorization transaction. Owner changes to input bindings outside supported UI, duplicate creation across tabs, and uncertain network write acknowledgments need separately authorized isolated database review. A failed acknowledgment is not proof that a write never committed; refresh/readback is required. An interrupted new OBS room may remain inactive for recovery, without a new provider input because OBS Hub uses its already-owned profile input.
5. **Timeout cancellation:** expired acceptance deadlines discard late results; the wrapper does not prove underlying SDK/auth work was aborted. Read-only status work can finish later but cannot revive the discarded activation result. Real timeout/rate-limit behavior is mocked, not observed.
6. **Coordinated rollout:** new expected-input status replies and fresh activation functions must ship together only after approved schema readiness. Old hosted endpoint replies lacking the input binding are rejected by Main, not treated as connected. Neither endpoint nor app was deployed here.
7. **Actual devices/media:** no real OBS import, Cloudflare publish/ingest, browser camera, private/profile download, physical device, two-device HLS playback, reconnect or provider rotation was exercised. Public HLS fields/projections remain unchanged; real OBS/Cloudflare end-to-end readiness is not claimed.