# Post sharing: repost and share-count records (review candidate)

Not applied. The shared live database is unchanged.

## What it adds
- `post_reposts`: one row per member and original post. A repost is a pointer; nothing from the post is copied.
- `post_share_events`: one row per member, post, channel (`message`, `link`, `external`) and, for messages, recipient.

Both tables are closed to visitors and members. The app's server first checks that the member may see the
original post (audience, private profile, blocks, moderation) and only then writes with the service credential.
The app already detects these tables: until they exist the Share menu shows no Repost and counts nothing.

## Rehearsal
`bash release-candidates/post-sharing/run.sh` builds a throwaway local Postgres from the structure-only snapshot,
applies `schema.sql` and runs `scenarios.sql`. Result on Dec 7 2026: ALL 23 CHECKS PASSED.

## To turn on (needs the owner's separate approval)
1. Apply `schema.sql` as a migration.
2. Nothing to publish for the tables themselves; Repost appears once the published app includes the Share menu.

## Undo
`rollback.sql` drops both tables (recorded reposts and counts are lost).

## Risks
- New rows only; no existing table, policy or function changes.
- A repost of a post that is later removed or restricted stays as a row but shows "This post is no longer available".
