# Consolidated final launch integration and activity status — Dec 18 2026, 01:30 UTC

Environment: preview of the main project (shared live database, read only), private throwaway database for the
rehearsal, real Stripe account read with GET requests only. Nothing published. No live database, payment, rate or
supplier change. Totals unchanged: **11 of 18 systems, 67 of 79 checks**.

## Evidence
| Item | Result | Kind |
|---|---|---|
| Full automated suite | 3,681 passed, 0 failed, 9 skipped | automated |
| Activity status database rehearsal (release-candidates/member-activity) | 60 of 60 | tested in isolation |
| Activity store (one batched request, live updates, sign-out, hidden members, viewer change, fallback) | 6 tests | automated |
| Activity rules, Companion Mode rules, estimated total | 7 + 10 + 4 tests | automated |
| Dot and setting on real pages at 1280 and 390 wide, Owner account, stand-in status answers | pass, no page errors | verified in preview (not real status data) |
| Stripe, real account: New York registration active; default code General - Tangible Goods | read | pending Owner step in the Tax Center |
| Stripe, real account: sellers 0mnJ Manual (enabled), rlav Daily (enabled), 7npx Daily (not finished) | read | rlav still automatic |
| Stripe, real account: two notice destinations, still without payment succeeded/failed/cancelled, delayed payment, dispute notices | read | pending Owner approval |
| CJ: scan running, 26 results in the last 30 minutes, 9,563 products published, no error | read | checkout test not run |
| Staff: Admin without a personal code | @MeekM | pending Owner action |

## Not verified
- Activity status with real data: the database change is not applied, so the preview shows the dot only with
  stand-in answers. Two accounts on two physical devices: not done.
- Every live room change of this round: preview and tests only, no real device.
- PB Bazaar test checkout, New York checkout with the real local rate, a withdrawal to a bank.

## Two-device activity test (after the release that applies the change)
Accounts A and B, each on its own device, both on pullbidlive.com, B looking at A's picture in Messages.
1. A opens the site: B sees green within a few seconds, without refreshing.
2. A leaves the phone untouched: yellow after about 7 minutes, gray after about 20.
3. A taps the screen: green again at once.
4. A signs in on a computer too, then signs out on the phone: still green. A signs out on the computer: gray at once.
5. A sets Activity Status to Nobody: A's dot disappears on B's screen (not gray). Back to Everyone: it returns.
6. A blocks B: no dot either way. Unblock.
7. A starts a public show: red dot, also for a signed-out visitor; it disappears when the show ends.
8. A watches a live show without touching the screen for 10 minutes: stays green.

## Android internal build
Workflow: "PullBid Live — Android (Play Internal)" (`android-internal` in codemagic.yaml), branch `main`, started in
Codemagic → PullBid Live → Start new build. Artifact: the signed `.aab` listed under the build's Artifacts; the
workflow also sends it to Google Play → Internal testing. In Play Console → Testing → Internal testing → Testers,
add the tester's Google account and send them the opt-in link. Tester checklist on a real Android phone: installs
and opens; sign in with Google and with email; Home, Marketplace and a listing load; open a live show with picture
and sound; send a chat message; open the camera in Smart Scan; a notification arrives; link pullbidlive.com/... opens
in the app; rotate, background and return without a crash. Nothing is submitted for public release.
iPhone: a new build is needed for background sound on the lock screen (the audio setting added Dec 17) and for
Apple sign-in once the Apple Developer credentials exist.

## Costs
No new service. Activity status uses the existing live-update service: about one small message per active member
per minute, delivered only to people who have that member on screen and may see them.
