# Daily Crate repair — prepared, NOT applied (needs its own owner approval)

Fault (reproduced by `run.sh` against the live source hash): the crate step's result column `reward_slug` has the same
name as the inventory column, so every badge, title, frame and theme prize (850 of 1,310 weight, about 65% of openings)
fails with `column reference "reward_slug" is ambiguous`; only XP prizes open. Nothing is saved by a failed opening.

`schema.sql` replaces only `open_daily_crate`:
- inventory prizes save; duplicates are counted and reported as not new;
- today's opening is claimed in one atomic step, so simultaneous requests give exactly one prize;
- a repeat call the same day returns today's prize from the member's own history (a lost reply never hides the prize);
- same prize list, weights, order, random draw and XP: 300 fixed-seed draws pick exactly what the unchanged rule picks.

28 checks in `rehearsal-output.txt`. `rollback.sql` is rehearsal-only (it restores the fault). No records are created or
removed by applying it; switching back needs no data change.
