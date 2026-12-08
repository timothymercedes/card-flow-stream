# Member account sync (review candidate)

APPLIED to the live database Dec 8 2026 23:48 UTC with the owner's approval (drizzle/migrations/0144, plus 0145 which removed default visitor table permissions on these two tables). Verified in two separate signed-in browsers: pins both ways, PB Bazaar save/list/open/remove. Native apps not tested. Replaces `release-candidates/account-layout-preferences`.

## What it adds
- `member_synced_state`: one row per member and kind — Home layout, navigation (phone bar, computer top bar,
  More order, Pinned Favorites), private Saved Center collections, recent searches, Your Activity history.
- `member_saved_items`: private bookmarks for PB Hub, PB Bazaar, Vault, PB Trade, Community posts and Reels
  (id only; what a member may see is still decided by each division's own rules; 500 per division).
- Members reach only their own rows; visitors reach nothing; nothing existing changes.

## App side (already in the app, needs no setting)
`src/lib/accountSync.ts`, `accountSyncStores.ts`, `accountSyncEngine.ts`, `src/hooks/useAccountSync.ts`.
The app asks for the table; while it does not exist the answer is "unavailable", the device copy is used and the
screens say "saved on this device". Once applied, the same code saves to the account with no further change.

## Rehearsal
`bash release-candidates/member-account-sync/run.sh` — throwaway local Postgres from the structure-only
snapshot (no live rows) plus a local data API; runs the app's own `accountSync.ts` through it.
Dec 8 2026: 34/34 database checks; app code 4/4 before approval, 38/38 applied, 3/3 closed, 2/2 reopened;
existing permissions and functions unchanged (fingerprint); recovery kept every record; rollback and re-apply pass.

## Not yet verified
- Bookmark buttons and Saved Center lists for the six divisions are not built yet (only the storage and its rules).
- Two real browsers/phones signed in to the same account after the table is applied; iOS and Android apps.

## To turn on (owner's separate approval)
Apply `schema.sql` as a migration. No setting, no code change; publish only if app changes since the last
publication are also wanted live.

## Undo
`recovery.sql` closes both tables and keeps every record (reverse: `recovery-undo.sql`). `rollback.sql` is
rehearsal-only.

## Risks
- Two devices changing the same thing within a second: the later save wins.
- One extra small read per kind when a signed-in page opens.
