# Moving the three once-a-day jobs off busy minutes — PREPARED Dec 5 2026, NOT applied

Nothing in this document has been done. Each change needs the owner's go-ahead.

## Why
The scheduler gives every call 5 seconds. When several calls leave in the same second, one can spend all
5 seconds just finding the address and is never sent. A job that runs every few minutes simply runs again;
a once-a-day job has no second chance that day. Measured on Dec 4, 18:00–24:00 UTC (calls per minute of the hour):

| Minute | Calls leaving together | What runs then |
|---|---|---|
| :00 | 5 per hour | catalog scan, expire-offers, auction-ending, show-reminders, shipping-reminders (+ daily jobs at 04:00 and 14:00) |
| :15 | 3 per hour | catalog scan, expire-offers, auction-ending (+ the 03:15 daily job) |
| :05, :10, :20 … | 3–4 per hour | the 5- and 10-minute jobs |
| any other minute | 1 per hour | catalog scan only |

No daily job has been lost so far; this removes a risk, it does not repair a failure.

## Safest changes (one job at a time)

| Job (id) | Today (UTC) | Proposed (UTC) | Why this minute |
|---|---|---|---|
| financial-reconciliation-managed (35) | `15 3 * * *` | `13 3 * * *` | Only the catalog scan runs at :13. Stays before the 03:40 shipping analytics and before Stripe reconciliation. Two minutes EARLIER, so it never overlaps its own old twin (job 14 at 03:15) while that still exists. |
| stripe-reconciliation-managed (36) | `0 4 * * *` | `3 4 * * *` | Only the catalog scan runs at :03. Still after financial reconciliation; clear of 04:00 (five calls + the card-catalog sync) and 04:17 (notification clean-up). |
| daily-buyer-digest-managed (38) | `0 14 * * *` | `3 14 * * *` | Only the catalog scan runs at :03. Buyers get the digest at 9:03 AM instead of 9:00 AM New York. |

Avoided on purpose: :17 (fraud sweep, notification clean-up, trusted-seller review), :23 (Shopify sync every
3 hours, incl. 03:23), :40 (shipping analytics), every minute ending in 0 or 5.

For the daylight-saving digest replacement (`docs/daily-digest-dst-schedule.md`) the same minute applies:
create the pair at `3 13 * * *` and `3 14 * * *`. The hour gate only looks at the hour, so :03 passes it;
checked for every day of 2027 and 2028 in `src/test/dailyJobMinuteShift.test.ts`.

## How each change is made (schedule-only; no code, no database change)
1. Read the job's current id, name, endpoint and body from the schedule list.
2. Update that one job with the new minute and the SAME endpoint and body.
3. Read the list again and confirm only the minute changed.
4. After its next run, confirm one successful answer (within about 6 hours, while the scheduler still has it).

Do them on different days, starting with the digest (lowest stakes), and never in the hour before the job
is due: changing a schedule a few minutes before its time can skip or double that day's run.

## Rollback
Update the same job back to its old minute (`15 3`, `0 4`, `0 14`). Nothing else to undo.

## What this does not fix
- The old reconciliation jobs 14 and 15 stay on 03:15 and 04:00 until their retirement is approved.
- The catalog scan still leaves every minute; the held 15-minute pause is what reduces its load.
- Until the run history is applied, a lost daily call is only visible in the scheduler's ~6-hour log.
