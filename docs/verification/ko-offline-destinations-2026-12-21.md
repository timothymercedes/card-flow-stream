# K.O. offline destination search — Dec 21 2026

Environment: local preview at localhost:8080; working tree based on be3725a8. No publication, shared-data migration, purchases or paid-provider actions.

## Implemented
Search uses the existing privacy-filtered `search_users` for usernames and the current public-show list for show titles. Offline creators can be selected and are not removed by live-list refreshes. Selections are deduplicated by member, not show. Offline-origin picks retain their protected-handoff marker when a creator goes live. Reopening the panel clears an old search so suggestions can reappear. KickOut has one stable accessible label on phone and desktop and is available in Flex as well as Regular Live.

Viewer navigation sends a null-live-room destination to its ordinary `/@username` profile, never `/live/null`; existing profile audience rules still decide what is visible. The overlay explains the profile handoff. An offline handoff cannot finalize a running auction merely because its new database step is unavailable.

## Checks
- Simulated Regular Live and Flex destination panels passed at 1280×1800, 1504×851, 820×1180 and 390×844: offline suggestions, username selection, live-title results and approval-pending refusal. Phone tools opened through More tools; tests isolated simulated shows from real realtime updates.
- Actual signed-in member search found @timmy013120 without requiring a running show. Show context was controlled; the search response was real, not stubbed.
- Simulated Regular Live and Flex viewer countdowns navigated to `/@timmy013120` successfully. This proves browser routing, not a real audience transfer.
- 18 focused tests passed (15 K.O. rules, 3 timed-note rules).
- 22 isolated database-contract checks passed, including canonical identities, offline-to-live resolution, block/deactivation exclusions, notification consent/retries, auction refusal and record-preserving recovery.
- Independent review's two medium findings addressed: followed recipients now use a protected privacy-filtered projection; an offline-origin pick continues through canonical resolution and recipient notices after going live.
- Compilation reported build OK after the source changes.

## Approval and acceptance still open
The new followed-creator suggestion projection and offline handoff/recipient notices require the separately rehearsed `release-candidates/ko-offline-destinations/schema.sql`. They are not installed in the shared database. Missing functions produce an honest pending-update notice, not a successful transfer or ended show.

The earlier `release-candidates/live-ko-notes/schema.sql` also remains unapplied: all-member requests and timed-note saves still need their own approval. Browser simulations are not real-account or physical-device verification. Neither this work nor the earlier camera work is declared physically verified.
