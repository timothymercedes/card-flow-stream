# Isolated release plan: iPhone push notifications only

Nothing in this plan has been done. Each step waits for its own approval.

## Current state (audited read-only)

| Item | State |
|---|---|
| Live website version | `177be26f35ecdf1da42faf3a3850b5694717caef`, published Dec 5 2026 23:33 UTC |
| Latest saved version | `3def9901ae13fc833ccac61c235428a6d6bd5e29` (6 saved commits ahead of live) |
| Working tree | Clean, no unsaved edits |
| iPhone and Android Firebase files (saved) | `pullbid-live`, number `919835305159`, `com.pullbidlive.app` |
| `FCM_SERVICE_ACCOUNT` | Present in project secrets. Google sign-in and the no-delivery send check passed (HTTP 200) from the preview side only |
| iPhone/Android devices saved in the live database | None |

### Is the updated `FCM_SERVICE_ACCOUNT` on the live server?

It cannot be confirmed read-only, and the platform rule says it is not there yet: a changed secret reaches the preview at once, but the published site only receives it at the next publish. The secret was replaced after the Dec 5 publish, and the project reports unpublished changes. Live server logs show no push activity in the last hour, so there is no direct evidence either way. Working assumption: the live server still holds the old, dead credential until the site is published.

## Candidate commits

| Commit | Needed for | Push-related files |
|---|---|---|
| `2a8a09b2` | iPhone build (startup crash fix) | `package.json`, `bun.lockb` (Capacitor 8.3.4 to 8.6.3), `codemagic.yaml`, `scripts/verify-ios-scene.mjs`, `src/test/iosSceneLifecycle.test.ts` |
| `a7b38559` | Live website and iPhone build | Website: `src/lib/push.ts`, `src/lib/nativePushToken.ts`, `src/lib/push.functions.ts`, `src/server/fcm.server.ts`. Build: `scripts/patch-ios-push.mjs`, `codemagic.yaml`, `branding/native/icon-only.png`, `branding/build.py`. Test: `src/test/iosPushToken.test.ts` |
| `3def9901` | iPhone and Android builds | `ios-config/GoogleService-Info.plist`, `android-config/google-services.json` |

### Minimal server-side change for the live website

All four files come from `a7b38559`; no further code is needed.

- `src/server/fcm.server.ts`: `exchangeApnsToken()` turns Apple's device token into a Firebase token (bundle `com.pullbidlive.app`, production Apple service).
- `src/lib/push.functions.ts`: `registerIosPushToken`, signed-in members only, token format validated.
- `src/lib/nativePushToken.ts`: token rules, 20 second timeout, pass-through for Android.
- `src/lib/push.ts`: the app calls the exchange before saving the device.
- Plus the new `FCM_SERVICE_ACCOUNT` value, which the publish itself delivers.

No database change is needed: devices are saved in the existing table.

### Native iPhone requirements for the next build

- `@capacitor/ios`, `@capacitor/core`, `@capacitor/cli` at `^8.6.3` (scene lifecycle; iOS 15 minimum kept).
- `@capacitor/push-notifications` `^8.1.1` (already present). No Firebase code inside the iPhone app.
- Build steps already saved in `codemagic.yaml`: scene check, token-forwarding patch and its check, production push entitlement, Firebase file copy, enlarged icon.
- Codemagic must build commit `3def9901` or later.

## Excluded from this release

| Commit | Content | Effect of a website publish |
|---|---|---|
| `578576b0`, `e5ffbd5c` | Certificate lookup function, its tests and notes | None. This function is not part of a website publish; it deploys on its own track. Whether it already went live when it was saved was not checked here and is outside this plan |
| `b2531922` | Address lookup (step 1) migration file and generated types | None. Already applied to the live database with approval on Dec 6. The address lock stays on hold |
| Docs, `roadmap.md`, `AGENTS.md`, tests, branding sources | Not served to visitors | None |

## Isolation strategy

A publish always ships the whole saved project; a single commit cannot be published on its own, and a draft cannot be published separately. Isolation therefore rests on proving that everything else in the publish is inert:

1. Freeze: no other saves between approval and publish.
2. Gate before publish: re-run the comparison `177be26f..HEAD` and confirm the visitor-facing difference is exactly the four push files, the generated types (type-only, for the function already live) and the Capacitor version bump. Any other file stops the release.
3. The one non-push effect to accept: the Capacitor bump changes the small bridge script the website serves to the apps (8.3.4 to 8.6.3, same major version). Risk is low; the only existing iPhone build already crashes at launch.
4. Stricter fallback, only if you reject item 3: temporarily restore `package.json`/`bun.lockb` to the live version for the publish and re-apply afterwards. It needs two extra saved commits and is not recommended.
5. Rollback: restore and republish the previous version. The push change is additive; browser notifications are unaffected.

## Order and approval checkpoints

```text
A  Run tests (read-only)      -> 12 push + 6 scene tests, full suite
B  Pre-publish gate           -> exact file list confirmed, freeze
C  Publish website            -> exchange + new credential go live
D  Post-publish check         -> live version = 3def9901 or later
E  Codemagic iPhone build     -> TestFlight, commit SHA confirmed
F  Device registration        -> iPhone saved as a device (read-only check)
G  One test notification      -> admin "Send test", own devices only
```

- Checkpoint 1: approve A and B (no changes to anything).
- Checkpoint 2: approve C and D (publish).
- Checkpoint 3: approve E (you start the build in Codemagic).
- Checkpoint 4: approve F and G (first real notification).

## Evidence

- Have: Google sign-in HTTP 200; no-delivery send check HTTP 200; both Firebase files verified; 18 automated tests passed when written; iOS project generation checked against the 8.6.3 template.
- Missing until a real device: Apple issuing a token, the live token exchange, lock-screen delivery, a real Xcode compile and launch on iOS 27.

## Remaining risks

- Apple key: Key ID, Team ID and the Production slot in `pullbid-live` cannot be seen from here. A mistake shows only at the first real send as a third-party auth error.
- Apple developer settings: Push Notifications must be on for `com.pullbidlive.app` and in the signing profile. The build warns but does not stop if missing.
- Token exchange permission: only tested against a simulated reply. The service account's messaging role may not cover it; the first attempt will log the exact refusal, and any extra permission would need your approval.
- Live credential: unconfirmed until step F succeeds.
- Codemagic source: the build must pick up the saved commit; confirm the SHA in the build log.
- Setup guides still name the old project in three lines (instructions only).
