# Story Highlights read loop (found Dec 5 2026)

Every read of `story_highlights` fails with `42P17 infinite recursion detected in policy for relation "story_highlight_items"`
(HTTP 500 on every personal profile). The highlight read rule queries highlight items; the items' owner rule (FOR ALL,
so it also applies to reads) queries highlights again.

`apply.sql` moves the visible-item check into `story_highlight_has_visible_item(uuid)` (SECURITY DEFINER, fixed search_path,
viewer still taken from `auth.uid()` and `can_view_story`), so items are read without re-entering their rules.
Visibility is unchanged. `rollback.sql` restores the exact live rule. `run.sh` proves the loop, the fix, rollback and
re-apply on a throwaway Postgres (10 checks). Applying to the shared database needs owner approval.
