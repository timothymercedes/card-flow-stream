**APPLIED LIVE Dec 29 2026 (migration 0298, Owner-authorized, body identical to apply.sql; live preflight fingerprints matched immediately before).**

# Security findings, Dec 29 2026 (13 database safeguards)

**Status: prepared and rehearsed in isolation. NOT applied to the shared database.** Applying needs the Owner's separate approval.

`apply.sql` changes no row. It replaces four live functions (hashes in `live-hashes.txt`, copies in `live/`), adds five small browser-only guards and replaces three read rules:

1. Username locks — nobody opens, redirects or overrides a review of their own account; an administrator's exemption covers other members' names only (the Owner keeps theirs); a suspended member cannot rename themselves.
2. Bazaar prices — only the store owner, a store administrator or platform management sets or changes a variant price; catalog staff keep editing stock and details. (No catalog staff exist today.)
3. Auction queue — an item sits only in the host's own show; other members read items only while the show is open to them and has not ended; host, winner, buyer and anyone with an offer on the item keep their access.
4. Arena badges (retired) — own badges only.
5. Account holds — read by administrators and the Owner; members still read their own.
6. Buyer restrictions / review queue — the database records who issued, cleared or resolved; a row cannot be pointed at another member.
7. Evidence and 8. Live chat — the time is the database's, so backdating cannot skip limits.
9. Daily login reward — one claim at a time per member.

`bash run.sh`: throwaway local database, 64 checks run before (proving each gap and today's behaviour), after, and again after `rollback.sql`, plus a simultaneous-claim race (2 rewards before, 1 after) and live-hash comparison. Passed Dec 29 2026.

Live data at preparation: no reviews, restrictions, review-queue rows, evidence, badges, store staff, moderators or support staff exist, and no queue item sits in another seller's show, so no current record or person is affected.

The Flex host rule is its own candidate (`../flex-host-verification`). The email-change alert and live-alert findings were fixed in app code (no database change).

Known effect: catalog staff need the store owner or a store administrator to add a new priced option. Other members no longer read queue items of an ended show.
