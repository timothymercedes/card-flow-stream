# Production-readiness report — Dec 20 2026 (evening)

Owner instructions of 19:11 UTC. Nothing was published and nothing was purchased.

## 1. PB Bazaar search — APPLIED to the live database (migration 0272)
Safety checks before applying: rehearsal rerun on a private copy (24 of 24 checks); the four steps that decide who
may see a product matched the live database; no step or lookup of these names existed; nobody was writing to the
table; 11,630 products (10,439 published), 20 MB.
After applying: product fingerprint identical (no record changed); three lookups present and valid; a visitor's
search through the new step returned the same 12 products in the same order as the old search; the database's own
timing for a word search fell from 42.2 ms (read every product) to 2.1 ms. Single visitor requests from the
workspace: 0.94 s the old way, 0.57 s through the step (network included, one sample each).
Undo: `release-candidates/bazaar-search-index/rollback.sql` (removes the lookups and the step, no record; the site
then searches the old way by itself).
Not checked: timing on the published site, which still runs the earlier code until the next publish.

## 2. Audio-Only mode — built, in preview
A headphones button on the show page and, when a show keeps reconnecting, a "Listen without video" button. A panel
explains the mode and always offers "Show video". Video stays the default; the choice is kept for that show while
the viewer browses with the floating window and resets for every other show.
Measured with the site's own player on temporary test broadcasts:
- Show sent the way OBS sends it: PASS. Sound only was loaded (no picture, one playlist), sound kept playing, and
  "Show video" brought the picture back. Data: about 158 kbps for sound alone against 411 kbps for the smallest
  picture and 1.1 to 4.3 Mbps for normal viewing.
- Show sent from a browser camera: NOT AVAILABLE. The video service refuses a sound-only request for these shows
  (answer 406), and an "inactive picture" request is answered with the picture anyway. The button is therefore not
  shown on these shows, and if the mode is ever asked for, the viewer is told and video carries on (checked).
Not offered on private shows. Bids, chat, the auction, the broadcast, the seller's monitor and other viewers are
untouched. Not checked: real phones, and a real OBS broadcast with a real viewer on a weak connection.

## 3. Lower OBS delay (provider low-delay mode) — NOT switched on
Checked on a temporary input with a 14-minute test pattern:
- Supported on the existing account: yes. The setting was accepted and the low-delay playlist was served
  (half-second parts, 1.5 s hold-back). Provider's published price: same per-minute price as normal playback.
- With the site's current player settings: no gain (10.0 s behind against 9.1 s normally) and one stall.
- With player settings tuned for it: 1.7 s behind (sound alone 2.3 s), but 3 pauses in one minute on a data-centre
  connection, against 1 pause in one minute normally.
- It is not part of the existing configuration: none of the existing inputs has the setting, so every seller's
  input would have to be changed. The provider still labels it beta. Untested on iPhone, on private shows and on
  inputs that are also used for browser-camera broadcasts.
The Owner's condition (no compatibility issues) is not met, so nothing was changed. Next step, if wanted: one real
OBS show on a test input with the tuned settings, watched on a phone and a computer.

## 4. Smaller pictures — off on the published site
The storage provider's own published rate is 100 distinct pictures a month included, then $5 per 1,000 distinct
pictures resized in a month. Lovable's documentation does not say whether or how this is charged on Lovable Cloud,
so the cost is NOT confirmed. The app holds about 295 resizable pictures today. Smaller copies are now handed out
only in previews; the published site always receives originals (browser and server both enforce it, tested).
To confirm: More → Usage, Storage and Network lines, after a few days of preview use.

## 5. Regression (rerun after the review fixes)
Full automated suite: 4,148 passed, 0 failed, 9 skipped. Build OK. Independent review: see the closing message.

## Temporary provider resources
Four temporary inputs were created for the measurements above and removed with their recordings.

## Still unverified (unchanged)
Live streaming on separate real devices; published-site timings; phone sharpness of smaller pictures.
