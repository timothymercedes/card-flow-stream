# First-time seller offer: enrollments at the rate in force — APPLIED LIVE

Found by review on Dec 22 2026, after the seller tiers (0281) made 5% the rate for new enrollments: the enrollment
check from migration 0236 refuses every rate but 3%, so no seller can be enrolled. No enrollment exists, so nobody
was charged a wrong rate.

- `schema.sql` replaces that one check: a new enrollment must carry the rate in force (the column default) and the
  $3,000 limit; no enrollment's rate or limit can be changed afterwards; the other rules are unchanged. No row changes.
- `run.sh`: `ALL PASS: 14 checks` (`rehearsal-output.txt`), including the fault reproduced under the live check
  (compared by hash, `live-hash.txt`), the tier switch-off and an exact undo.
- `rollback.sql` restores the earlier check exactly; use it only together with the tier switch-off.
- Why the tier rehearsal missed it: its hand-built promotion table had no copy of this live check.

## Applied

Dec 22 2026, migration 0282 (Owner-approved, body identical to `schema.sql`). Live check before: hash `d45e30c52a4c486dfa64b67574509447`; after: `03aff13a68a2ab4882be4251169fe96f`, trigger enabled, still security invoker.
A self-cancelling live probe answered: new enrollment 500; rate 300 refused; limit 500000 refused; rate edit refused; 30-day term refused. Enrollments 0 and orders 11 before and after.
Undo: `rollback.sql`, only together with the tier switch-off.
