# Picture and store design updates in the Community Feed

Owner directive Dec 20 2026: a new public profile picture, cover photo, store logo, store banner or published store
redesign appears in the Community Feed without the member reposting it.

- schema.sql: four live steps replaced (checked against live-hashes.txt), one trigger on the picture history, and
  the shape rule on posts accepts the four picture kinds.
- backfill.sql: earlier public pictures and store designs at their original dates; repeatable, notifies nobody.
- recovery.sql: switch-off that keeps every record (the four steps return to what ran before).
- run.sh: 57 checks on a throwaway copy (rehearsal-output.txt).

Rules proven by the rehearsal: one post per picture; several changes within thirty minutes keep one post that follows
the newest picture and keeps its reactions and comments; hiding or deleting a picture, a store losing approval, a
profile that is not public (cover photos) or the member's "pictures" choice hides the post at once; browsers cannot
create or redirect these posts; a failed announcement never stops a picture from being saved. Cover photos are
announced as a sentence without the picture, because cover files are kept in private storage.
