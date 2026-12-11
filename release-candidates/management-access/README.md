# Management access protection and automatic management following (review candidate — NOT applied to the live database)

Work package 1, items 11 and 12 of docs/development/management-center-universal-search-directive.md.
Rehearsed Dec 11 2026: `bash release-candidates/management-access/run.sh` — throwaway local Postgres, 53 checks, starting
from exact copies of the live role, suspension and notice steps (hash-checked against the live database).

## What it adds
1. **Automatic management following** — a rule, not stored rows. The Owner and every active Administrator are connected
   to every member, existing and new, the moment either exists; the connection ends the moment the role is removed or
   the account is suspended. Nothing is written to `follows`: no follow notices, no change to follower counts, rewards,
   achievements or rankings, personal follows untouched, duplicates impossible, no backfill, no growth in storage.
   Moderators and Support are not included. The rule grants no access: no read rule consults it.
   `management_followers(member)` (the member sees their own; Owner/Administrators see anyone's), `is_management_follow`.
2. **Essential official notices** — `notify_official(member, 'security' | 'case' | 'official', text, link)` reaches the
   member's notification bell even when they switched notices off. Bell only; push, email and text keep following the
   member's settings. Only the server and active staff can send one; existing notice rules (length, internal link,
   hourly cap) still apply.
3. **Investigation records cannot be erased** — reports, tickets, restrictions, name history, security events and staff
   audit history cannot be deleted by any signed-in account, staff included (today a Moderator could delete a report).
   They are closed or resolved instead. Only the server may remove a row, for an approved retention purge.
4. **Privileged sessions end with the role** — removing a staff role or suspending the account ends every unlocked
   staff-area session for that account at once and records it in the administration history. (Live today the role
   checks already fail at once, but an unlocked staff-area session row stayed until it expired.)

## Unchanged, by decision still open
The live rule "Staff members cannot be blocked" (`user_blocks_protect_admins`) is kept exactly as it is. The directive
also says personal staff accounts should follow ordinary blocking rules outside official duties; whether to relax the
live rule is the Owner's decision (asked Dec 11 2026). Management tools do not consult blocks either way.

## Not applied means
The app does not call any of these yet. Nothing in the live database changes until the Owner approves applying it.

## Switch off
`recovery.sql` drops the triggers and functions. It stores no rows of its own, so nothing is lost.
