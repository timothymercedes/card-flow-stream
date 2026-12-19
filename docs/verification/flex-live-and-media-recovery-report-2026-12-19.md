# Flex Live redesign, media recovery and remaining requirements — verification report

Date: Dec 19 2026, 03:15 UTC. Environment: main preview (shares the live database). Nothing published. No charge,
payout, refund, postage or paid service. PB-001079 untouched. Directive: docs/development/flex-live-redesign-remaining-2026-12-19.md

## 1. Latest high-priority review finding
Finding: reopening the payment page for an unpaid Live win sent a new expiry time with the same retry key, so the
card processor would refuse every reopen. Corrected in commit 8de7d7f5: a reopen returns the first payment page with
its original expiry. Evidence: 9 automated checks with a stand-in processor. Not verified against the real card
processor; automatic expiry stays off.

## 2. Readiness figures
| Figure | Earlier reports | Last report | Tracker today |
| --- | --- | --- | --- |
| Technical checks | 67 of 79 (Dec 15 onward); 68-71 quoted in chat on Dec 17-18 and withdrawn | 67 of 79 | 67 of 79 (84.8%) |
| Launch systems | 9 (Dec 15), 10 (Dec 17), 11 (Dec 18) of 18 | 9 of 18 (wrong) | 11 of 18 (61.1%) |

- No requirement was downgraded. The "9 of 18" in the last report was an older figure copied in error; it is corrected there.
- The higher technical figures (68, 70, 71) were never supported by the tracker and were withdrawn on Dec 18.
- The tracker file marks 68 rows passed, but one of them (sending a withdrawal to a seller's bank) says in its own
  title that it is partial, so it is counted as 67.
- Not complete (7 systems): Stripe test payments and notices, Live auctions, PB Bazaar, Seller payouts and reserves,
  Taxes and reconciliation, Security and staff boundaries, Website and phone apps.
- Nothing in this report raises either figure: no real-device, real-payment or real-carrier check was made.

## 3. Historical media recovery (approved, applied)
Migration 0264 = the rehearsed schema (27 checks) plus one recovery run. Read back from the database afterwards:
| Recovered | Count | Owner | Visibility |
| --- | --- | --- | --- |
| Earlier profile pictures | 6 | 5 @timothymercedes, 1 @TheOnePieceShop | private |
| Earlier store logos | 6 | @timmy013120 | private |
| Earlier store banner | 1 | @MeekM | private |
Current pictures were recorded too (15 records) so history is complete; every record has its original upload time;
no file was copied, moved or deleted. Not recorded, as instructed: 5 files of deleted accounts, 6 deleted posts kept
for staff.

## 4. Built in this round
| Item | Evidence |
| --- | --- |
| "Your picture history" in the owner's Photos, with original dates, private | Seen signed in as the Owner (8 pictures) |
| "Post to Community" for one earlier picture: member starts it, picture is checked, original date in the text, never twice | 3 automated tests; button seen; not pressed (it would create a real post) |
| Flex host toolbar: Mic, Cameras, Guests, Sounds, More; End Flex apart, opens the confirmation only | Phone-sized screen (390 x 844), stand-in live state, all writes blocked |
| Floating Soundboard, Flex from Vault and End Flex buttons removed; Soundboard opens inside the toolbar and scrolls | Same check |
| Flex summary: duration, viewers, peak, followers, guests, Shout Outs, Shout Out earnings, reactions, chat, promotion | Seen on /flex-insights with the Owner's real ended broadcast |
| View Flex Insights, Return to Community, Share Flex Recap; no Seller Hub link | Code + insights page seen; the end-of-broadcast window itself not opened (needs a real ending) |
| "Shout Out" and "Promote" wording in Flex; "Tips" renamed in the show summary | Code |
| Viewer totals shown as "Not recorded" instead of a false 0, in Flex and Live Auction summaries | Database read: viewer records are removed as viewers leave |
| Layout rules for 1-8 participants (grid, spotlight, guest windows), upright and sideways | 18 automated tests |
| Guest windows no longer stack on each other after the fourth | Automated test; no real guests |

## 5. Not built or not verified
- Flex viewer screen with grid, spotlight, picture-in-picture, per-viewer move/resize/pin: rules only, screen not built.
- Tablet-specific Flex layouts; broadcasting participants marked apart in the viewer list.
- Unique and peak viewers: nothing saves them. Needs a database change, not prepared yet.
- Automatic Community announcements for picture and store changes; Visit Store button; earlier pictures on public Photos.
- Media audit of messages, notifications, comments, follower lists, search and admin screens.
- Smart Shipping and Smart Bundles at checkout, PB Store and PB Trade screens; translations.
- Real devices: none. No Flex with 2, 4, 6 or 8 real participants, no rotation, OBS, Companion Mode, Shout Out or Promote payment.

## 6. Still waiting on the Owner
- unpaid-win-recovery (41 rehearsal checks) and smart-shipping (34) database changes.
- Postage route; seller stamp credit; PB-001079's $0.80.

## 7. Independent review follow-up — Dec 19 2026, 03:11 UTC
- Shout Outs received now counts the messages saved by the existing Flex button as well as paid tips. Safe-mode requested amounts are never called earnings. Confirmed tip host shares remain counted; paid message rows without a recorded host share leave earnings Not recorded. Failed counts and truncated earnings also remain unknown.
- Guest totals stay Not recorded: current stage membership is deleted when guests leave, so it cannot establish historical attendance. No guest-history database change was made.
- Flex Insights waits for session loading before showing the sign-in prompt.
- Guest-window positioning supports eight local/remote tiles, including the non-host view with its own preview and remote host.
- Verification: 32 targeted tests passed, including the complete summary read path; signed-in /flex-insights checked read-only at desktop size, showing Guests: Not recorded. Build log passed. No real cameras, Shout Out payment or participant session was tested. Readiness counts unchanged.
- Nothing published, no database changes or money movement in this follow-up; PB-001079 untouched.
