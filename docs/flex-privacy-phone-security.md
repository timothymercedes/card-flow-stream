# Private Flex and phone-camera security addendum

Date: 2026-11-29. Code and disposable fixtures only. No production SQL was run, no policies/grants/storage/provider settings changed, no Calls session or broadcast created, and nothing was deployed. The owner reported zero current private streams; no production rows were queried in this pass.

## Unapplied candidate

`release-candidates/flex-privacy/0071_private_flex_and_phone_camera.sql`

SHA-256: `f1565f104dea1ee9ec304cc2aa4a4ee2d1fc7960d4cd0ff15e4bfb8aadba24c1`

This filename is a review label only. It is outside both migration journals and follows the still-unapplied 0069/0070 coordinated Live candidates; the manual 0068 production history versus the Drizzle journal ending at 0067 must still be reconciled before registration.

## Proposed database boundary

- `stream_can_read(stream_id)` is a boolean-only, non-recursive `SECURITY DEFINER` helper. Public streams stay readable; private streams require the stream host, an accepted participant, or an admin/owner role.
- The existing permissive SELECT policies on `live_streams`, `stream_collab_participants`, and `stream_cohost_tracks` are replaced with that same boundary. Public Flex participants/tracks remain readable; private rows/metadata/tracks are invisible to anonymous users, ordinary viewers, pending invitees, unrelated users, and removed participants.
- Direct participant self-insert no longer proves acceptance. Existing host-managed and `SECURITY DEFINER` invite/request acceptance paths remain; host and accepted participant behavior is preserved.
- Deleting a participant deletes their cohost track in the same transaction. Track updates require current host/participant membership, so a removed member cannot retain write access.
- Ending a stream deletes transient cohost tracks. Leaving LIVE or becoming inactive revokes the phone session. This covers the authenticated end-session handler, KO/direct owner updates, pause, and admin shutdown without changing auction settlement.

## Phone-camera implementation

- `createPhoneCameraToken()` uses 16 cryptographically random bytes: a 128-bit, 32-hex-character URL token.
- The browser hashes the token with SHA-256. Only the hash is sent to `start_phone_camera_session` / `authorize_phone_camera`; raw tokens are not stored in the credential table, shown in public profiles, printed in app console output, or included in RPC payloads.
- `start_phone_camera_session` is host-only and stores the hash in owner-bound `live_stream_credentials` with a ten-minute expiry.
- `authorize_phone_camera` returns only allow/deny plus expiry. It requires the exact hash, no revocation, future expiry, `status='live'`, and `is_active=true`. Wrong, expired, revoked, paused, and ended sessions deny anonymously.
- The phone page validates before requesting camera permission and revalidates every 30 seconds. Host revocation, expiry, stream end, disconnect, and replacement clean up peer/channel/media state. Disconnected peers leave LIVE after an eight-second grace period; signaling has a twelve-second timeout.
- Until the candidate is applied, new phone setup fails closed with a visible unavailable error instead of silently using the old unvalidated channel. Existing production behavior is unchanged because nothing was published.

## Checked application paths

- Public discovery already excludes private rows: home, Live directory, Flex directory, public landing/counts, category shopping, and admin live counts use `is_private=false` filters.
- Direct Live room reads use the explicit safe public projection; owner credentials are merged separately. Accepted-participant membership is re-queried on realtime changes and every ten seconds so removal tears down the existing call even if a DELETE event is not delivered.
- `CollabPanel`, host kick, and self-leave all converge on participant deletion; the proposed database trigger now removes tracks even for callers that do not issue a second delete.
- `useCloudflareCalls` is the only cohost track metadata consumer/publisher. Its SELECTs now depend on the proposed RLS; the existing Calls proxy remains authenticated and session-owner checked. No anonymous Calls permission was added.
- The existing stale-track background purge remains unchanged. The new end trigger handles immediate transient cleanup rather than waiting for that purge.
- Studio phone pairing and `/join-cam/$streamId/$token` both use the new hash/expiry lifecycle. Studio cancellation and end revoke immediately; server/direct shutdown is covered by the database trigger candidate.

## Cloudflare private-media safeguard (November 29 addendum)

No new schema is required for this layer; candidate 0071 remains unchanged and unapplied. Cloudflare's [Live Input API](https://developers.cloudflare.com/api/go/resources/stream/subresources/live_inputs/methods/create/), [live playback guidance](https://developers.cloudflare.com/stream/stream-live/watch-live-stream/), and [signed-token format](https://developers.cloudflare.com/stream/viewing-videos/securing-your-stream/) are the basis for this design.

- Every input request now carries an explicit `is_private` boolean. Public auctions/public Flex retain `recording.requireSignedURLs=false`. Private Flex requires `recording.requireSignedURLs=true` and exact `recording.allowedOrigins` entries for the hosts `pullbidlive.com`, `www.pullbidlive.com`, `card-flow-stream.lovable.app`, and the verified current preview host (bare hostnames: Cloudflare rejects a protocol). No wildcard or customer-supplied origin is accepted.
- Both Flex creation and the existing-room browser-camera replacement pass the privacy flag. Other OBS/auction callers explicitly default to public behavior.
- The configured secret-name inventory contains no Cloudflare Stream signing key. Consequently private creation returns `PRIVATE_FLEX_SIGNING_REQUIRED` **before any provider POST** until `CLOUDFLARE_STREAM_SIGNING_KEY_ID` and `CLOUDFLARE_STREAM_SIGNING_JWK` are securely configured from a Cloudflare-generated signing key. No placeholder key was created and no provider key-generation request was made.
- `authorizePrivateFlexPlayback` is an authenticated server function. It independently requires a live, active, `show_off` private stream and either host ownership or a current accepted-participant row. Guests, pending invitees, removed/unrelated users, and admins without membership receive no playback URL or token. Signing keys are read only inside the server handler.
- Tokens use Cloudflare's documented RS256 `kid/sub/exp/nbf` claims, expire after five minutes, omit download permission, and replace the live-input ID in the HLS manifest path. The browser refreshes authorization after 255 seconds. A membership re-check removes the player and signed URL; no unsigned fallback is rendered. An already issued provider token cannot be remotely revoked and may remain valid for its remaining five-minute lifetime, so removal is not claimed as instantaneous provider-side revocation.
- A missing provider setup produces a visible creation/playback error. Even a successful create response must echo `requireSignedURLs=true` and exactly the approved origins; otherwise the input is disabled when possible and no Flex row is created. Hiding `cf_playback_hls` is not treated as media protection: unsigned direct manifest access must be denied by Cloudflare once this candidate is deployed.

## Verification

`bash scripts/tests/flex-privacy/verify_flex_privacy.sh` executes the exact candidate on disposable PostgreSQL 17 and actual local PostgREST with fixture-only JWTs:

- Before the candidate, the fixture reproduces anonymous private row/participant/track exposure under the original permissive policies; after it, anonymous, ordinary viewer, pending invitee, and unrelated users retain public access while private equivalents are absent.
- Host, accepted participant, admin, global owner: private row/participant/track visible.
- Removed participant: track deleted atomically; private row, participant list, and tracks immediately absent through both RLS and actual HTTP reads.
- Direct unauthorized participant self-insert denied; accepted track update succeeds.
- Correct live/unexpired phone hash allowed; wrong hash, non-host start, non-host revoke, expiry, pause, explicit revoke, and end all deny. End also deletes transient tracks.

`python3 scripts/tests/flex-privacy/verify_phone_browser.py` uses fake camera APIs and fully intercepted backend calls at 390/360px:

- Invalid and expired links make zero camera requests.
- A valid unexpired link reaches the fake permission gate only after authorization.
- RPC payloads contain the stream ID and 64-character hash, never the raw token; page text and browser console contain no raw token; no horizontal overflow occurred.

The November 29 media addendum adds `deno test --no-check supabase/functions/create-stream-input/privacy_test.ts` (**3 passed**) for fail-before-create, exact origins, and provider-response confirmation. `src/lib/privateFlexPlayback.test.ts` (**8 passed**) exercises host/accepted authorization, guest/pending/removed/unrelated/admin denial, public/ended/auction denial, missing-setup errors, real RS256 signatures, and actual local HTTP manifest requests with unsigned/valid/expired/tampered tokens. `python3 scripts/tests/flex-privacy/verify_private_playback_browser.py` passed at **1280/390/360px**: guests requested no media, valid signed manifests loaded from the intercepted fixture, expired manifests were denied, removal unmounted the player, and no unsigned fallback, overflow, or page error occurred. These tests use generated fixture keys and intercepted/local HTTP only; Cloudflare was never contacted.

Full Vitest: **87 files passed, 1 skipped; 647 tests passed, 9 pre-existing skips**. TypeScript and latest automatic preview build passed.

## Explicit limits

No real phone device, WebRTC peer, Cloudflare Calls session, host/viewer two-device playback, Cloudflare signed manifest, or production private Flex session was exercised. The tests prove isolated authorization and lifecycle behavior, not real media transport or provider enforcement. Production policies/functions remain unchanged and future private Flex rooms remain dependent on separately approved migration and coordinated deployment of candidate 0071, the input creator, and the playback authorizer. Until then, the current deployed creation behavior has not changed.
