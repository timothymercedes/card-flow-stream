# K.O., MOD tile and timed chat notes — readiness

Test date: Dec 21 2026. Environment: local preview sharing Lovable Cloud; browser writes were intercepted and simulated. Database rehearsals used a throwaway local PostgreSQL, not Lovable Cloud.

## Implemented in preview

- Separate host/viewer K.O. explanations. K.O. means a handoff, not a ban. Host explanation distinguishes accepting a request from firing K.O., destination selection and eventual show end.
- Signed-in members can open a request dialog in the Live list or in an accepting show. Request identity and eligibility are enforced by the prepared database functions, not by browser-supplied identity. Destination must be live before acceptance; non-live requests stay pending.
- Existing dashboard statistics retained, MOD tile added with count and direct access to the existing moderator list.
- Host/moderator Promo / Note in Chat tools and Announcement opens the same controls. Every whole-minute duration 1–10; content up to 200 characters. Stationary public slot is outside chat scrolling, with countdown, expiry and early clearing. Existing pinned comments remain separate.
- Alert editor preserves the latest saved K.O. and Live announcement choices; floating chat buttons remain tappable.

## Verification

| Check | Result | Evidence |
|---|---|---|
| Focused rule/camera/layout/moderator/auction regression | Passed: 229 tests, 10 files | Project Vitest test command, two workers |
| Protected database candidate | Passed: 53 checks | release-candidates/live-ko-notes/run.sh |
| Concurrent K.O. retries | Passed | One pending row; sender advisory lock |
| Concurrent note replacement | Passed | One current note; both records retained |
| Safe switch-off | Passed | Request and note row fingerprints unchanged |
| MOD tile and note UI | Passed, simulated responses | Regular Live and simulated Flex: 1280×1800, 1504×851, 820×1180, 390×844 |
| Note timer, stationary placement, clear, automatic expiry | Passed, simulated responses | /tmp/browser/ko-notes/check.py |
| K.O. descriptions, request without watching, pending then acceptance | Passed, simulated responses | /tmp/browser/ko-workflow/check.py |
| Missing database functions | Passed | No optimistic note or false success; clear pending-update message |
| Independent code review | Two medium findings fixed | Saved-choice overwrite and pointer-events wrapper |
| Physical devices and real cross-account notices | Not tested | Requires real host/member/mod screens |
| Streaming quality or provider connection | Not verified by this work | Headless camera-less checks saw existing connection failures |

## Production approval package

`release-candidates/live-ko-notes/schema.sql` has NOT been applied. It makes the requester's live-show reference optional, adds protected request/answer functions with caller-derived identity and rate limits, closes direct browser request writes, and adds retained timed notes with audience-checked reads and host/active-moderator-only writes. A current destination is required before viewers can move. No financial, auction, Vault or Photos records change.

Recovery only revokes write entry points and keeps every record. Recovery undo restores these entry points. Destructive rollback is not offered. The candidate uses the verified live K.O. column contract and isolated admission helper contracts; final live fingerprint/grant checks remain necessary immediately before approved application.

Until approval/application, the app explains that new request/note saving is pending. Since preview shares production, there is no fake local persistence. The prior direct live-host request path is deliberately not a fallback: it cannot enforce all-member protection.

No publication, paid service, label, payment or external provider setting change was made. No new provider costs were incurred; this environment does not expose a final Lovable credit charge for the current turn.
