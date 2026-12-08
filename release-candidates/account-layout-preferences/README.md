# Account-synchronized layout preferences (review candidate)

Not applied. The shared live database is unchanged.

## What it adds
- `member_layout_preferences`: one row per member with their own Home layout (`home`: section order and hidden
  sections) and navigation choices (`navigation`: reserved for navigation shortcuts and Pinned Favorites).
- Members read, save, change and reset only their own row. Visitors have no access. Size and shape are limited
  by the database. It is presentation only and grants access to nothing.

## App side
`src/lib/accountLayout.ts` and `src/hooks/useHomeLayout.ts` already read and save the account copy, but only when
`VITE_ACCOUNT_LAYOUT_SYNC` is `"true"`. Until then layouts stay on each device (temporary, per the owner's
Dec 8 2026 clarification) and the app never asks the database for this table.

## Rehearsal
`bash release-candidates/account-layout-preferences/run.sh` builds a throwaway local Postgres from the
structure-only snapshot (no live rows, no connection to the shared database), applies `schema.sql`, runs
`scenarios.sql`, then proves `rollback.sql` and that the schema applies again.
Result on Dec 8 2026: ALL 25 CHECKS PASSED, ROLLBACK PASS, REAPPLY PASS.

Not yet verified: the app reading and saving through this table in a browser on two devices (needs the isolated
draft's test database).

## To turn on (needs the owner's separate approval)
1. Apply `schema.sql` as a migration.
2. Set `VITE_ACCOUNT_LAYOUT_SYNC=true` and publish.

## Undo
Unset the setting (the app returns to device storage and saved rows stay). `rollback.sql` drops the table and is
for rehearsal or for a table that holds no member layouts.

## Risks
- New table only; nothing existing changes.
- Two devices saving at the same moment: the later save wins.

> SUPERSEDED Dec 8 2026 23:40 UTC by `release-candidates/member-account-sync` (one table for all synced preferences). Do not apply this one.
