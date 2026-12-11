# Account deactivation (review candidate — NOT applied to the live database)

Reversible, separate from permanent deletion (Owner's rules, Dec 9 2026). Rehearsed Dec 11 2026:
`bash release-candidates/account-deactivation/run.sh` — throwaway local Postgres, 61 checks, shared database never contacted.

## What it adds
- `account_deactivations` (one row while deactivated) and the permanent `account_deactivation_history`.
- `account_deactivate` / `account_reactivate` / `account_deactivation_blockers`: server-only. A browser cannot run them;
  the app's server runs them only after confirming the member's identity (password, or for accounts without a
  password a sign-in in the last 10 minutes), in both directions.
- `account_is_deactivated(uuid)`: yes/no, open to everyone.
- Two added read rules: posts and Stories of a deactivated account are visible only to the member and Owner/Admins.
- Member searches (`search_users`, `search_public_profiles`) leave deactivated accounts out — the live bodies plus one line each.
- Items on sale are hidden (visibility `private`), remembered, and returned to sale on reactivation.

## Rules proven in the rehearsal
- Must finish first: an open live show, an auction of theirs with a bid, being the highest bidder, a paid order not yet shipped.
  (Owner may change this list; it is the cautious default so nobody else's money or bid is left hanging.)
- Nothing is deleted or altered: orders, posts, Stories, follows, suspensions keep the same fingerprint throughout.
- Enforcement is never bypassed: a suspension or selling limit stays; on return the items stay hidden while one applies,
  and any selling rule that refuses an item keeps that item hidden without stopping the reactivation.
- Buyers still read their orders from a deactivated seller; the member still reads their own orders.

## Not covered yet (stated, not hidden)
- The public profile page by direct link still shows the member's basic profile; it does not yet say "deactivated".
- Feeds or rows built by server-side projections (not the browser's own reads) are not filtered by this package.
- The listings step was rehearsed against a stand-in for the live seller rules on listings; confirm on the team test copy
  that hiding and returning items passes the live listing triggers.
- A deactivated member is stopped by the site-wide notice in the app, not by per-action database rules.

## App side (already in the app, harmless until applied)
`src/lib/accountDeactivation*.ts`, Settings → Account deactivation, and the site-wide notice `DeactivatedGate`.
Until this package is applied the Settings page says "not available yet" and nothing changes.

## Switch off
`recovery.sql` stops new deactivations, removes the two read rules and restores both searches exactly; every record is
kept and deactivated members can still come back. Reverse with `schema.sql` then `recovery-undo.sql`.
