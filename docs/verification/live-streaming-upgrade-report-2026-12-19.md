# Live streaming, camera and Live room upgrade — verification report

Date: Dec 19 2026 (UTC). Environment: preview only. Nothing published, no database change applied, no payment,
refund, payout or postage. PB-001079 was not changed.

## Implemented and checked in the preview
- Live room sections: video, chat and auction controls no longer overlap on phone, upright tablet, sideways tablet
  and computer, for seller and buyer (8 views captured before and after; no sideways scrolling, no page errors).
- Chat: compact / bigger / hidden, remembered per device; on computers the chat column can be dragged wider.
- Join and leave notices in chat, with a per-viewer switch; members who hide their activity are never announced,
  also when the privacy lookup fails.
- Buyer view: choose main and second camera, split or picture-in-picture, zoom up to 4x, fit/fill, reset.
- Camera Manager for the host: add, reconnect, replace and remove each camera, with an alert when no camera
  reaches buyers.
- Camera reconnect fault: a camera that finished opening after it was removed stayed open and blocked the next
  attempt. It is now released. Not tested on real phones or cameras.
- Live shipping figure: raw single cards show the $0.80 card rule to US buyers; buyers outside the US keep the
  show's shipping, as the charge does.

## Prepared, not installed
- Unpaid Live win recovery (release-candidates/unpaid-win-recovery): one database step closes a win 30 minutes
  after the show ended, returns the item, records the nonpayment and sends one notice to each side. Rehearsed on
  a private copy: 41 of 41 checks, including undo. Saved-card charges and Checkout both claim a win before paying.
  Still needed before activation: the card-processor check that closes open payments, a 30-minute end time on
  Checkout sessions for Live wins, and Owner approval of the database change.

## Not verified
- Real cameras, real phones and tablets, OBS, and a real broadcast: the captures used a stubbed show without video.
- Two-device checks of join/leave notices and of the buyer's camera choices.
- Translations: new wording is English only.

## Independent review
2 medium, 2 low: international raw-card estimate, Checkout skipping the payment claim, one outdated test
expectation, activity privacy failing open. All four corrected. Open point left for the Owner: "Add camera" still
clears cameras that have no picture before opening the new one.

## Tests
Full suite: only the 6 earlier sign-up email checks fail (unchanged). Build OK 02:02 UTC.
Before/after sheets: Files > live-room-before-after.
