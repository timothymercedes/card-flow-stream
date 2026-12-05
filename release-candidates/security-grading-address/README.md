# Graded-certificate ownership (candidate, NOT applied — owner decided "not yet" on Dec 5 2026)

Scan item: "Concurrent grading lookups can reassign another user's record". The order-address rules that used to
sit here moved to `release-candidates/security-order-addresses/` (a different design; see that README).

Rehearsal: `run.sh` on a throwaway Postgres (non-root) applies `apply.sql` twice, runs the scenarios, then
`rollback.sql`. The harness copies the live graded_cards table, grants and policies exactly.

## Live state (read Dec 5 2026)
- 0 rows. Privileges: anon, authenticated and service_role each hold every table privilege.
- Policies (all for role public): owner insert, owner update, owner/admin/owner-role read, owner/admin/owner-role delete.
- One trigger (updated_at). Unique (grader, cert_number). Deleting the Vault card or the account removes the row.
- Nothing else depends on the table: no database function, view, other table's policy or foreign key refers to it.
- The only code that touches it is `supabase/functions/grading-lookup/index.ts`, always with the service credential
  (which bypasses row rules). No screen calls that function and no admin screen edits certificates.

## Exactly what apply.sql removes
| Who | Before | After |
| --- | --- | --- |
| Signed-out visitor | read, add, change, delete (all refused by row rules today) | nothing |
| Signed-in member | read own, add own, change own, delete own | read own, delete own |
| Administrator / owner | read all, delete all, add/change only their own | read all, delete all |
| Server (service credential) | everything | everything, except moving a certificate (below) |

Dropped policies: "graded cards owner insert", "graded cards owner update".
New trigger `graded_cards_ownership_guard`: owner, grader and certificate number can never change for any caller,
the server included, and a certificate can only sit on its owner's own Vault card.

## How authorized writes keep working
- Registration and refresh run on the server with the service credential: unaffected (rehearsed).
- The currently deployed lookup uses an upsert. With the guard in place a same-owner refresh still succeeds and an
  attempted takeover is refused by the database, so the rule is safe to apply before or after the new lookup ships.
- Administrators keep read and delete; a wrong registration is corrected by deleting it and registering again.
- A future grading integration works as long as it writes through the server. Two things it could NOT do without a
  further approved change: let a member's browser write certificates directly, and move a certificate between
  members (no transfer process exists; that needs its own rule).
