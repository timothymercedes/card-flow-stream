# Background uploads and loading speed — report (Dec 6–7 2026, preview only)

Nothing was published. No database structure, access rule, sign-in, payment or production data was changed.

## 1. Upload manager — what was built
- One queue for the whole app, mounted at the root, with a status button and panel on every page: file name, percent, status (waiting, preparing, uploading, saving, waiting for connection, finished, failed), Retry, Cancel, Clear finished.
- Files and progress steps are kept on the device in IndexedDB (never session storage). After a refresh or reopening the app, unfinished uploads continue from the step they reached. Saved files are removed on completion, after 48 hours, or when a different member signs in on that device.
- "Finished / Published" is shown only after storage accepted the file and the record was saved and read back.
- Duplicate protection: a repeated request returns the upload already running; each store/save step runs once per upload; a retry first looks for a Story or post already created by an earlier attempt; two open tabs never run the same upload.
- Lost connection: the upload pauses at once ("Waiting for your connection to come back"), continues when it returns, and does not use up retry attempts. Other failures are retried three times, then shown with Retry. Refusals that retrying cannot fix (too large, not allowed, signed out) stop immediately with the reason.
- Files over 6 MB use resumable transfer, which continues a partial upload instead of starting over.
- Notices: one in-app notice on completion or failure (with Retry). If the member already allowed notifications and is on another tab, a system notification is shown as well. No notice for small uploads that belong to a form still open.

### Connected
| Area | How |
| --- | --- |
| Profile picture, cover photo | Full background: editor closes, profile updates itself when saved |
| Story (photos, video, text-only) | Full background: Studio closes; text, stickers and drawings are kept with the upload |
| Community Feed photo post | Full background |
| Product photos (three listing photo tools) | Shared queue while the form is open |
| Storefront logo and banner | Shared queue while the form is open |
| PB Bazaar store and product pictures | Shared queue while the form is open |
| Profile post photos/videos, Settings avatar | Shared queue while the form is open |
| Message attachments, voice messages, Live chat photos | Shared queue while the conversation is open |
| Review photos, dispute evidence, insurance claim evidence | Shared queue while the form is open |
| Reels | Not connected: video posting is still switched off pending the rating/monitoring approval |
| Vault | Vault adds use catalog pictures and the listing photo tools above; there is no separate Vault upload |

"Shared queue while the form is open" means progress, automatic retries and Cancel work and the upload continues during navigation, but the listing/message/store record itself is still created by that page.

## 2. Speed — what was changed
- Account information is read once per page: repeated sign-in events no longer make every part of the page reload its data; roles, level, daily bonus and the first inbox load are shared between the parts of the top bar.
- Profile: the owner's name and picture show immediately while the rest loads; community posts load together with the rest instead of afterwards.
- Homepage sections and store details load at the same time instead of one after another; one repeated homepage request removed; the feed no longer loads its lists twice on opening.
- Pictures and videos on profiles, PB Bazaar, stories and archives are fetched only when near the screen; Reels and visitor media stop downloading when you move away.
- Stories: only the story on screen is downloaded, and the next photo is fetched ahead so moving forward is immediate.

## 3. Measurements
Preview server in the sandbox, real account data, second visit of each page (browser cache warm). Timings on this server vary by a few hundred milliseconds between runs and the sandbox restarted between the two runs; the request counts are exact.
"Content" = main content shown with no loading placeholders. "Settled" = last data or picture request finished.

### Signed in, desktop (1280×1800)
| Page | Content before → after (ms) | Settled before → after (ms) | Data requests before → after | Repeated requests before → after |
| --- | --- | --- | --- | --- |
| Home | 635 → 382 | 6989 → 3909 | 78 → 69 | 24 → 16 |
| Personal profile | 3141 → 1800 (header 3102 → 1198) | 3632 → 2424 | 85 → 51 | 41 → 11 |
| Community Feed | 3448 → 1762 | 6869 → 4030 | 70 → 48 | 23 → 6 |
| Reels | 3179 → 1710 | 3395 → 1657 | 53 → 34 | 20 → 5 |
| Marketplace | 3847 → 1355 | 4803 → 2155 | 58 → 39 | 21 → 6 |
| Discover | 650 → 290 | 3657 → 1625 | 57 → 38 | 21 → 6 |
| Live | 822 → 306 | 4589 → 1775 | 55 → 36 | 19 → 4 |
| PB Bazaar | 736 → 303 | 16406 → 14190 | 79 → 56 | 19 → 4 |
| PB Store | 552 → 284 | 3647 → 1713 | 53 → 34 | 19 → 4 |
| Seller storefront | 5076 → 1836 | 5346 → 2358 | 91 → 60 | 46 → 19 |
| Settings profile | 2789 → 1293 | 4005 → 1791 | 93 → 56 | 45 → 11 |
| Vault | 4310 → 1595 | 7609 → 1938 | 66 → 42 | 25 → 6 |
| Messages | 1471 → 877 | 4413 → 1840 | 58 → 33 | 25 → 4 |
| Orders | 1441 → 828 | 4093 → 2531 | 72 → 47 | 31 → 10 |
| Collection | 404 → 277 | 4182 → 3157 | 61 → 42 | 21 → 6 |

### Visitor (signed out), desktop
| Page | Content before → after (ms) | Data requests before → after |
| --- | --- | --- |
| Home | 432 → 483 | 15 → 15 |
| Personal profile | 2247 → 2274 | 8 → 7 |
| Community Feed | 1809 → 1436 | 9 → 9 |
| Reels | 1595 → 1046 | 1 → 1 |
| Marketplace | 1819 → 1381 | 6 → 6 |
| Discover | 322 → 297 | 2 → 2 |
| Live | 418 → 318 | 3 → 3 |
| PB Bazaar | 454 → 288 (settled 6712 → 5844) | 27 → 23 |
| PB Store | 334 → 268 | 1 → 1 |
| Seller storefront | 2395 → 1577 | 10 → 10 |

Visitor pages were already light; most of the gain is for signed-in members.

### Signed in, phone (390×844) and tablet (820×1180), after
| Page | Phone content / requests | Tablet content / requests |
| --- | --- | --- |
| Home | 369 ms / 69 | 371 ms / 69 |
| Personal profile | 1840 ms / 51 | 1946 ms / 51 |
| Community Feed | 1721 ms / 53 | 1725 ms / 48 |
| Marketplace | 1340 ms / 39 (before: 1735 ms / 58) | 1485 ms / 39 |
| Reels | 1736 ms / 34 (before: 2732 ms / 53) | — |
| Vault | 1556 ms / 39 (before: 2408 ms / 62) | — |

Raw "after" data: `.lovable/reviews/perf-data/`. The raw "before" files were lost when the sandbox restarted; the figures above were recorded before it did.

## 4. Tests
- Complete automated suite: 1,874 passed, 9 skipped. New: 10 upload-queue rules (completion only after save, duplicate request, retry without repeating a step, attempt limit keeps the file, no retry of a refusal, offline wait, cancel, continue after reopening, no cross-member loading, one tab per upload) and 2 shared-read rules.
- Browser, with a temporary test member, on desktop, phone and tablet sizes — all passed: profile picture upload continues after moving to another page; connection lost mid-upload then restored; saved picture shows after reload; cover upload interrupted by a page reload continues and finishes, and the profile updates without a manual refresh; nothing left on the device afterwards; cancel removes the upload with no "saved" notice; a Feed photo that cannot reach storage fails after three attempts with the reason and Retry, and nothing is posted.

## 5. Not checked / limits
- Publishing a real Story and a real Feed photo to the end: not run, because it would show test content to real members. The upload half was exercised; the publish step is the same server check as before.
- Files over 6 MB (resumable path) and video uploads: not exercised.
- Installed iOS and Android apps: not available here. In the installed apps and in phone browsers, an upload pauses when the system suspends the app and continues when the member returns; true background transfer needs a native plugin and new app builds.
- Closing the tab or app pauses uploads; they continue next time the app is opened on the same device (a file the browser could not store, such as in private browsing, shows "Keep PullBid Live open until this finishes").
- Completion push notifications while the app is closed are not sent: completion is detected on the device.
- No server-made thumbnails or video transcoding: both need storage/processing changes that require approval.
- PB Bazaar still takes about 14 s to finish loading all visible product pictures on a tall desktop screen: each picture is delivered through its own permission check, which was deliberately not weakened.
- Visitor view of a personal profile is unchanged (about 2.2 s to the header).
- Vault, Seller Hub, public store and inbox still load their whole lists; paging them changes those screens and was left for a separate pass.
