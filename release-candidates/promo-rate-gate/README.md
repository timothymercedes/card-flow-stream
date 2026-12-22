# First-time seller offer: enrollments at the rate in force — PREPARED, NOT APPLIED

Found by review on Dec 22 2026, after the seller tiers (0281) made 5% the rate for new enrollments: the enrollment
check from migration 0236 refuses every rate but 3%, so no seller can be enrolled. No enrollment exists, so nobody
was charged a wrong rate.

- `schema.sql` replaces that one check: a new enrollment must carry the rate in force (the column default) and the
  $3,000 limit; no enrollment's rate or limit can be changed afterwards; the other rules are unchanged. No row changes.
- `run.sh`: `ALL PASS: 14 checks` (`rehearsal-output.txt`), including the fault reproduced under the live check
  (compared by hash, `live-hash.txt`), the tier switch-off and an exact undo.
- `rollback.sql` restores the earlier check exactly; use it only together with the tier switch-off.
- Why the tier rehearsal missed it: its hand-built promotion table had no copy of this live check.
