# Live streaming corrections and viewing upgrade — Dec 17 2026

Environment: preview (shared live database, nothing written to it), commit after `418e8f9d`. Nothing published, no
database change, no payment or Stripe setting touched.

## What changed

| Area | Change | Where |
| --- | --- | --- |
| Go Live categories | Searchable picker: categories and subcategories, the seller's own category, up to 5 with one primary, popular and recently used, remove with one tap. Own categories are filed under a parent for discovery; prohibited names, links, duplicates and spam are refused and re-checked whenever a name is shown. Used for shows started now and scheduled, the stream-type dialog and the OBS defaults. | `src/lib/liveCategories.ts`, `src/components/live/LiveCategorySelect.tsx` |
| Buyer screen | Three bounded sections: video with its own control bar, chat, auction and bidding with Shout and Promote. No control is drawn over another section. Full-screen video is a buyer's choice. | `src/routes/live.$id.tsx` |
| Cameras | Buyers tap a camera or its name to enlarge it and "All cameras" to return. The choice is local to the buyer's screen. Camera names are the seller's ("Host Camera"); device names and device identifiers are no longer published or drawn into the picture. | `src/lib/liveCameraView.ts`, `src/hooks/useStudio.ts` |
| Chat | Compact rows sized to their text, own scroll area, follows new messages only at the bottom, hide and show. In full-screen video, messages fade after 7 seconds and stay in the history. Join notices are small, temporary and local; they are no longer saved as chat messages under a viewer's account. | `src/routes/live.$id.tsx` |
| Auction section | Item, current bid, countdown, shipping, estimated card processing, estimated total, status, bid buttons. Fit and picture-in-picture moved into the video bar. | `src/routes/live.$id.tsx` |
| Round start | The server asks the video service whether the broadcast is connected before a round starts; a running round is never touched. | `src/lib/broadcastReady.server.ts` |
| Mini-player | One shared player for a show; leaving the page moves the same video element into a movable, minimizable window with mute, close, tap to return, bid and countdown; closes when the show ends. | `src/lib/liveSession.ts`, `src/components/live/LiveSessionHost.tsx` |
| Background | Lock-screen controls, device setting "Keep live show sound playing in the background" (Settings → Accessibility), iPhone build flag for background audio. | `src/routes/settings.tsx`, `codemagic.yaml` |

## Architecture finding: individual cameras

The seller's page combines the cameras into one 1280×720 picture and sends one video. A buyer's camera choice enlarges
that camera's area of the picture on the buyer's own device.

- Cost, bandwidth and latency: unchanged. One connection per viewer, as before.
- Limits: a camera is only offered while the seller has it on screen; an enlarged camera has the resolution of its share
  of the picture (half the width in a two-camera split); OBS shows are one picture and offer no camera choice.
- True separate camera feeds (each camera at full quality, selectable even when the seller is not showing it) need one
  video per camera through the video service. Each extra camera a buyer watches is billed as additional delivered
  video and adds upload load on the seller. Not built; needs the Owner's decision on cost.

## Automated results (not device verification)

- New tests: `liveCategories.test.ts` (9), `liveCameraView.test.ts` (6), `liveSession.test.ts` (5),
  `broadcastReady.test.ts` (4).
- Browser check with a stand-in show (an ended show whose answers were altered in the test browser only; nothing saved):
  1280×800, 390×844, 360×640. Video, chat and auction sections do not overlap at any size; chat rows are sized to
  their text; no saved "has joined" message is shown; camera names read "Host Camera" and "Camera 2" for a device-named
  camera; enlarging and returning works; hiding chat gives its space to the video; leaving for Home keeps the same video
  element in the mini-player and returning gives it back; "Back to live" closes it.
- No real picture or sound can be received in the test browser, so playback itself was not observed here.

## Needs a physical device (none of this is claimed)

### Independent review follow-up (Dec 17, 22:30 UTC)

- Corrected the card-scan quick-start path to reserve the start lock and check the broadcast before setting a
  live round or timer. A refused start still spotlights and hypes the scan; a running round's bid state stays untouched.
- Corrected voice-triggered queue cards: they stay queued when the round is refused or its write fails, and are marked
  live only after the round write succeeds.
- Targeted regression: `liveAuctionStart.test.ts` (7 checks) and `broadcastReady.test.ts` (4 checks), all passed locally.
  These are automated checks, not live broadcast or settlement evidence. Launch counts remain 11/18 and 67/79.
- Provider status during an in-app WHIP broadcast and lock-screen audio/unmute synchronization remain physical-device
  checks. No live record, service setting, payment setting or publication was changed by this follow-up.

1. Single-camera broadcast: picture and sound on a second computer and a phone.
2. Two-camera broadcast: both cameras visible; tap each to enlarge; "All cameras".
3. Sound continues while switching cameras.
4. Public chat on phone and computer; private team chat seen only by host and moderators.
5. Chat scrolling, the new-messages button, hide and show, fading in full-screen video.
6. One bid: timer in step on both devices, bid button reachable in every layout.
7. Shout and Promote open and behave as before.
8. Mini-player: leave the show with "Browse and keep watching", move it, minimize it, mute, return, close.
9. Background sound after locking the phone or switching apps (browser, then the installed apps).
10. Picture-in-picture button (browser, then the installed apps).
11. Turn the host's connection off for 20 seconds: buyers see "Reconnecting", then the picture returns; no new round can start meanwhile.
12. End the show: buyers see it ended and the mini-player closes.
13. Card processing shown on the live screen equals the amount on the payment screen and the receipt.
14. iPhone and Android apps: all of the above after a new build (the iPhone background-audio flag is only in a new build).

## Not done

- Database-level refusal of a hand-made "start round" request: needs a database change (a saved "broadcast connected"
  time checked by a rule on the show). Present only as a server check today.
- Android picture-in-picture in the installed app: needs native code and a test build.
- Outbid and auction-ending notifications while in the background: existing push alerts are unchanged; nothing new added.
- Live room wording is English only (as before); the Go Live picker is translated.
- Tablet and landscape phone: use the computer or phone layout by width; not separately designed.
