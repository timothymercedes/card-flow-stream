# Private show chat privacy (candidate, not applied)

Status: PREPARED ONLY on Dec 5 2026. Not applied, not yet run on a throwaway database. Shared-database security change: needs owner approval.

What the two-member test showed on a private test show:
- Outsider member: could read the host's comments and post a comment (the show row itself was correctly hidden from them).
- Visitor: refused (but refused on every show, public ones included — see Part B in apply.sql).
- Chat photos had the same gap through the app; that part is already fixed in app code (authorizeMessageMedia + privateShowPhotoAllowed, tested).

Before applying: run apply.sql on the isolated communications harness (release-candidates/communications/run.sh) with added cases for
host / admitted co-host / outsider / visitor on private and public shows, live and ended, then rollback and re-apply.
Known effect to confirm with the owner: after a private show ends, admitted co-hosts lose chat access (host keeps it), matching the show row.
