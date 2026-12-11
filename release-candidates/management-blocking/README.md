# Personal blocking apart from official management access (review candidate — NOT applied to the live database)

Owner correction of Dec 11 2026 to work package 1, item 11. Rehearsed with `bash release-candidates/management-blocking/run.sh`
(throwaway local Postgres, 29 checks, starting from exact copies of the live blocking and staff-area steps, hash-checked).

## What changes
1. **Members can block a staff member's personal account** (Owner, Administrator, Moderator or Support) like any other
   member. Today every staff account is unblockable.
2. **Official PullBid Live accounts cannot be blocked** (the accounts listed in `platform_accounts`, today @pullbidlive).
   Today that account holds no staff role, so it *can* be blocked — this closes that gap.
3. **A block never obstructs staff at work.** "Visible unless blocked" rules stop hiding content from a staff member
   only while they are signed in to the staff area with their personal access code in that same session
   (`staff_code_unlocked`). In any other session — their phone, their personal browsing — the block applies in both
   directions. A suspended or removed staff member loses this at once.
4. **Privacy is untouched.** Only the block is waived. Private profiles, followers-only posts, private Vault items and
   private messages are decided by other rules that this package does not touch.
5. **Personal contact stays blocked.** Private messages, calls, group invitations and message reactions between the
   member and the staff member's personal account honour the block both ways (`comm_users_blocked`, unchanged).
   Official contact goes through support tickets, dispute threads and official notices, none of which consult blocks.

## After applying
The Block button already asks the database whether an account is official once that step exists, and falls back to
today's staff check until then (src/components/UserActionsMenu.tsx), so no further app change is needed.

## Switch off
`recovery.sql` restores the two earlier steps byte for byte (proven by hash) and drops the added one. Block records
are never removed.
