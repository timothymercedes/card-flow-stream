# Scheduled-job "timeouts" — review (Dec 4 2026, 17:10–23:10 UTC window) — nothing live was changed

Source: the scheduler's own response log (kept about 6 hours). It records outcomes but not which job made
each call, and the scheduler's internals cannot be read, so calls were matched to jobs by their timing,
count and answer text. Where that is an inference it is marked.

## What the 60% is

| Outcome | Calls | Job | Does the work finish? |
|---|---|---|---|
| "Timed out" after 5 s, every minute except 5-minute marks | 270 | Bazaar catalog scan (`bazaar-cj-scan-every-minute`, job 28) | YES. Its own record shows each run finishing about 40 s after it starts (e.g. started 23:10:00, finished 23:10:39). The scheduler only waits 5 s; the app keeps working. |
| "Timed out" with the 5 s spent finding the address (never sent) | 54 | Mostly the same catalog scan on 5-minute marks, when 3–4 jobs fire in the same second (inferred: the other 5-minute jobs show 70/72, 71/72 and 35/36 successes, the scan shows 5/72) | The call never left; the scan simply runs again the next minute. Nothing is skipped permanently. |
| "Timed out" after 5 s at 18:23:22 and 21:23:22 | 2 | Shopify catalog sync (`bazaar-shopify-sync-3h`, job 30) | Not proven from the log — it keeps no finish record. The run history below would show it. |
| "Timed out", scattered on 5-minute marks | ~17 | Catalog scan runs that started on a 5-minute mark | As the first row. |
| 200 OK | 203+ | expire-offers, auction-ending, show-reminders, shipping-reminders, fraud-sweep | Yes |
| 401 refused | 6 | The two old jobs retired earlier today (16, 17) | Expected; none since 21:00 |

So the high rate is almost entirely ONE job that is designed to work for up to 50 seconds, measured by a
scheduler that gives up waiting after 5. No duplicate runs happen: the scan takes a database lease, and a
second call during a run answers "another worker holds the lease" (22 such answers in the window).

## Real problems found

1. The catalog scan has been achieving nothing for hours: CJ's daily request allowance is used up
   ("Insufficient API points. Used today: 97260, Remaining: 0"). It still spends ~40 s every minute on
   refused calls. 0 products processed in the last 8 hours.
2. Calls that fire on the same second as several others can fail before leaving (address lookup takes the
   whole 5 s). A once-a-day job on a busy minute (03:15, 04:00, 14:00) could be lost that way with no retry.
   None of the daily jobs has been lost so far today; this is a risk, not an observed loss.
3. Nothing durable records whether a scheduled run finished. The scheduler's log disappears after ~6 hours
   and cannot tell "slow but finished" from "never arrived".

## Fixes prepared (all held; nothing published, no schedule touched)

- Catalog scan pause: after CJ reports the allowance is used up, the scan answers immediately and tries
  again 15 minutes later instead of every minute (`src/lib/suppliers/cjQuotaPause.ts`, 3 tests). Effect once
  released: on such days ~14 of every 15 calls answer in well under 5 s, and CJ is not hammered.
- Run history: every scheduled endpoint now reports, after it finishes, its duration, status and a short
  credential-free summary (`src/lib/scheduledJobMonitor.server.ts`, 11 tests). Refused callers are never
  recorded. It writes to a new table that is NOT applied
  (`release-candidates/scheduled-job-monitoring/`, 19 throwaway-database checks incl. rollback); until then
  it only writes one log line per run and changes nothing else.
- Health rule: a job is reported late when no successful run finished within its interval plus a grace
  period — this is what catches a lost call (`src/lib/scheduledJobHealth.ts`).

## Not changed, with the reason

- The scan still works past 5 s on productive runs, so the scheduler will keep saying "timed out" for
  those. Answering first and working afterwards would cut each run from 50 s to under 30 s on this hosting;
  that is a Bazaar throughput decision, not a safe silent fix.
- Moving the daily jobs off busy minutes (e.g. 03:17, 04:03, 14:02/13:02) would remove risk 2. It is a
  schedule change, so it is only recommended here.

## Needs the owner's approval

1. Apply the run-history table (additive; rollback drops only it).
2. Release the held scan pause + run history code.
3. Optional: shift the three daily jobs by 2–3 minutes.

## Addendum — Dec 5 2026, 00:05 UTC (final pre-release cycle; nothing live was changed)

Live records, last 6 hours (18:00–24:00 UTC Dec 4): 551 scheduler calls — 206 answered 200, 340 "timed out"
at 5 s, 5 refused (the two retired jobs; none after 21:00).

| Question | Answer from live records |
|---|---|
| Actual completion times | Catalog scan: starts on the minute, its own record shows it finishing ~40 s later (e.g. 23:50:00 → 23:50:39). Other jobs answer inside 5 s (200s). |
| Timeouts | All 340 are the scheduler's 5-second wait. Every ordinary minute has exactly one call (the scan) and it "times out" every time; the work continues. |
| Retries | The scheduler never retries. The scan is simply called again the next minute. |
| Overlapping runs | None: a second scan call during a run is turned away by the lease. |
| Failures | 0 server errors in the window. CJ allowance used up all day ("Used today: 98620, Remaining: 0"); 0 products processed since 10:36 UTC. |
| Shopify sync (job 30), reported "timed out" at 18:23 and 21:23 | The 21:23 run COMPLETED: all 7,211 Shopify options carry a sync time of 21:23:30. The 18:23 run cannot be proven either way — each run overwrites the previous sync time and nothing else records it. The next run (00:23 UTC Dec 5) had not happened when this was written. |

Why per-run proof is missing for everything except the scan: nothing durable records a run. The revised
run history (opened at start, closed at finish) is what will show completion times, cut-off runs, overlaps
and repeats for every job once approved.

Defect found in the code that is live today: when CJ refuses a request for lack of allowance, the scan can
(a) reject a good option because its shipping quote was refused, and hide a published product for it,
(b) record a product as "error" and move past it in the catalog walk, (c) use up a backfill attempt.
Seven "error" outcomes were recorded at 03:31 UTC on Dec 4. Fixed in the held work only.

## Addendum 2 — Dec 5 2026, 00:25 UTC (nothing live was changed)

- Last 3.5 hours of the scheduler's log: 109 answered 200, 165 "timed out" at 5 s, 0 refused, 0 server
  errors. Same picture as before: the every-minute catalog scan accounts for the timeouts.
- CJ's allowance reset at 00:00 UTC and the live scan is productive again (803 option checks in 30
  minutes), so its calls now run the full slice and will keep showing as "timed out" while finishing.
- "Answer first, work afterwards" was considered again and not built: unprovable in the test environment
  and it would shorten productive slices. The scheduler's 5-second wait is not configurable from the app.
- The reconciliation replacements (jobs 35, 36) first run at 03:15 and 04:00 UTC today; they are short
  database and Stripe reads that answered well inside 5 s when called by the old jobs' endpoint tests.
  Their completion must be read from the scheduler's log between 04:05 and 09:00 UTC.
