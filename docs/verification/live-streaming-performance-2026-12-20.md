# Live streaming performance — Dec 20 2026 (preview only; nothing published; no architecture or provider change)

Scope: Owner request 15:57 UTC. Regular Live Auctions and Flex Live. Live streaming is NOT verified: no separate-device broadcast has passed.

## Changed
| Area | Before | After | Evidence |
| --- | --- | --- | --- |
| Viewer start (WebRTC) | Waited for every network route, up to 1.5 s, before asking for the video | Asks as soon as the public route is known (1.5 s stays as the upper limit) | Workspace browser, 3 runs: public route known after 7–16 ms, all routes after 119–122 ms. Devices with several adapters or a VPN gain up to 1.5 s; not measured on real devices |
| Viewer start (outside-encoder shows) | HLS looked up only after the WebRTC attempt ended | Both asked at the same moment | Code path; not timed on a real OBS show |
| Viewer delay drift (HLS) | A viewer who buffered once stayed behind for the rest of the show | Playback runs up to 8% faster until back at the normal distance; jumps forward beyond 8 segments | Player setting; not timed on a real show |
| Host device workload | Picture mixed at the screen's refresh rate (60–144 times a second) for a 30 frames/s broadcast | Mixed 30 times a second | Automated test: 60, 75, 120, 144 Hz all give 30 frames/s, no burst after a stall |
| Camera start | Asking for permission opened and closed the camera first, even when already allowed | No test opening when the browser already allows the camera | Code path; real cameras not timed |
| Flex Live | Each participant's video rate unbounded | Capped at 900 kbps, smooth motion preferred | Setting; not measured with eight real participants |
| Measurements | None on screen | Host: "Broadcast measurements" under Camera Manager. Viewer: add ?stats=1 to the show's address | Automated tests of the calculations (7) |

Unchanged on purpose: bid pause when the host's broadcast is confirmed down; "Live" only with real frames; host camera arrangement controls; viewer layouts; 1280x720, 30 frames/s, 2.5 Mbps cap with quality lowered before delay builds; chat, bids and viewer count (one shared live channel plus presence, with a 3-second catch-up only while that channel is disconnected).

## Tests
Full suite 16:08 UTC after the review fixes: 4,108 passed, 9 skipped, 0 failed. Build OK 16:07 UTC. Independent review: 1 high (the player refused its new settings, so outside-encoder and private shows would not have played in most browsers) and 1 low (wrong wording in the measurements panel), both fixed; a test now builds the player with the real settings.

## Not measured (needs real devices; the workspace cannot carry video to the video service)
- Real host-to-viewer delay, dropped frames, camera start on real webcams/USB/phone cameras, sound in step with picture, reconnection, weak networks, many viewers at once.
- How to measure the real delay: point the host camera at a running stopwatch, photograph the host screen and the buyer screen together; the difference is the true delay. The on-screen readouts give each device's own share.

## Limits that need the Owner's decision (architecture or cost)
- Browser broadcasts reach viewers over WebRTC as one picture at one quality: a viewer on a weak connection cannot receive a lighter version. Per-viewer quality needs a different delivery method.
- Outside-encoder (OBS) shows play over HLS, several seconds behind by design; lower needs the provider's low-latency HLS option or WebRTC ingest from the encoder.

## PB Bazaar background check (same turn)
With no draft waiting, the "next draft" question read all 61,792 unchecked links (89 ms, measured) and was asked again for every product checked. It is now asked once per run, and again only after a new import. No database change.
