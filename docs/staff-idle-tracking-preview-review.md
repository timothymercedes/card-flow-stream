# PullBid Live — Idle Time Tracking review

**December 7, 2026 · Isolated release candidate and Preview implementation**

## Release state

The idle reports are integrated into the existing personal timesheet and Owner company dashboard. The candidate migration has **not been applied to production**. Nothing was published or deployed. No test accounts, notice acknowledgments, breaks, clock-ins or clock-outs were created by this task. Existing clock records and reviewer permissions were not edited or deleted.

**Important testing disclosure:** During a later signed-in Preview check, the Owner account was found to be clocked in. The existing per-minute staff activity reporter automatically runs while that page is open. It may have written browser-interaction markers during the check; these cannot be distinguished reliably from the Owner's concurrent activity. Live browser testing was stopped. Those markers are not hours and do not change clocked hours. They were not deleted or altered. Consequently, this report does **not** claim zero production writes for the entire task.

The current migration remains unapplied and idle collection remains off. The existing time clock can still be used for actual work. After the candidate migration is separately approved and applied, the version-2 monitoring notice will be required before the next clock-in. A shift already open stays open; its clock-out and break controls remain available.

## What is implemented

- The personal timesheet contains an **Idle and active time** report with Today, This week, This month, Custom dates and Lifetime views.
- The Owner dashboard contains the matching company summary and per-employee comparison. Admins, Moderators and Support remain limited to their own timesheets.
- Reports keep **Recorded shift time**, **Recorded breaks**, **Confirmed idle time**, **Away / unverified**, **Calculated active time** and **Idle percentage** separate.
- Shift history lists idle and away periods with starts, ends and durations. Incomplete periods display **end not recorded**, the last confirmation and a review warning; no end is fabricated.
- Idle detection is enabled only on the personal and Owner timesheet pages, while clocked in, off break and after acknowledging the applicable notice. Existing staff-area minute activity is separate.
- Mouse movement, clicks, keyboard events, scroll and touch reset the countdown; content, keys and pointer coordinates are not retained.
- Default threshold: **3 minutes**. An Owner-only setting changes it for future intervals; a settings history and each interval's original threshold are retained.
- Idle starts at the threshold timestamp, not at the previous interaction. The countdown itself is excluded. Browser event timestamps are validated against the server clock.
- Hidden-tab monitoring uses a separate Away countdown; periods passing the threshold are recorded as Away, not idle. Returning resumes monitoring.
- One open interval per shift, caller ownership checks and serialized writes prevent concurrent idle/away records. Break or clock-out closes a current interval; stale intervals are flagged without an end instead.
- Browser offline transitions reset the page session; reconnecting flags an old interval rather than filling its end. Heartbeats after a long gap cannot revive an incomplete period.
- Calculated active time cannot be negative. Invalid bounds, overlaps and break conflicts are flagged and their conflicting durations are excluded rather than guessed. Calculation helpers leave recorded shift-hour calculations unchanged.
- Preserved test-account shifts are excluded from real-company and lifetime reads. Nothing historical is backfilled.
- Dates use **America/New_York**, including DST and midnight splits.

## Complete migration and rollback

The review package includes the complete, unapplied `schema.sql`.

**Adds two tables:**
1. `staff_shift_idle_periods`: caller-owned idle or away intervals, event times, last confirmation, state/review markers, page session and original threshold.
2. `staff_time_idle_settings`: append-only threshold history, initially 180 seconds.

**Adds eight functions:** idle guard, threshold reader, stale timeout, internal closure helper, begin, confirm, end and Owner threshold update.

**Replaces five existing functions:** policy version, status, shift JSON projection, clock-out and break start. Existing role checks, correction/reviewer functions and clock-in/break-end behavior are retained. Existing tables, policies and table grants are not changed. The only initial row is the default setting; no employee time record is inserted.

New tables have RLS enabled and forced, with no browser grants or policies. Authenticated callers invoke narrowly scoped functions; the internal helpers are not browser-callable. New foreign-key/reporting indexes and an open-interval uniqueness index are included.

`rollback.sql` restores the five functions. If no idle periods exist, it removes the additions. Once real periods exist, it preserves the locked idle tables instead of deleting history. The rehearsal verifies the original functions against hashes read from production and checks their restoration after rollback.

The runner depends on the existing structure-only snapshot and previous three rehearsal folders. Those dependencies remain in the project; the package is a review bundle, not a standalone database installation.

## Automated test results

| Check | Result |
|---|---|
| Full application suite | **1,975 passed; 9 skipped** across 223 passing files and 1 skipped file |
| Isolated database rehearsal | **325/325 passed** |
| Earlier timekeeping scenarios included in rehearsal | **175 passed before adding idle tracking** |
| Database migration preserves earlier rows and unrelated objects | **Passed**, fingerprint checks |
| Empty rollback and rollback after collection | **Passed**, original functions restored and interval history retained |
| Preview build signal | **build OK** |
| Desktop and phone sample rendering | **Passed**, zero page horizontal overflow |

The full per-test logs are included. Nine pre-existing Stripe fulfillment tests remain skipped; they are unrelated to idle tracking. The example calculation passed: 9 AM–5 PM minus a 30-minute break gives **7h 30m recorded**, with 45 minutes idle giving **6h 45m calculated active**. Recorded time remains 7h 30m.

Tests cover Eastern midnight and DST splits; daily/week/month/custom/lifetime aggregation; account separation; test-record exclusion; separate Away time; exact threshold/event timestamps; nonnegative active figures; invalid bounds/overlaps; breaks; missing ends; stale heartbeats; policy acknowledgment; staff/Owner scoping; permanent records; correction preservation; and rollback.

## Security and access-control verification

**Passed in isolated PostgreSQL:**
- Guests cannot report idle or read timekeeping data.
- Staff and the Owner cannot directly read/write new tables.
- Admins and Moderators cannot read company timesheets.
- Another staff account cannot confirm or end someone else's interval.
- Owner company reads expose approved interval fields, not page session identifiers.
- Only the Owner can change the threshold.
- Ended/flagged intervals cannot be rewritten; deletion and truncation are refused.
- Missing acknowledgment blocks new clock-in; earlier acknowledgments remain intact.
- Existing correction, independent reviewer and self-approval protections remain in the regression rehearsal.

This is focused isolated access-control testing, **not** a claim that a new whole-platform security scan was run.

## Dashboard walkthrough

The screenshots in this package render the actual report components from **invented sample accounts and shifts**. They are not real employees and were never written to a database.

1. **Personal:** the default weekly view displays recorded hours beside idle, Away, calculated active and idle percentage; a yellow warning identifies an incomplete period. The period controls switch to daily, monthly, custom or lifetime reporting.
2. **Shift history:** the example shows two idle intervals and a separate Away interval. Another shift explicitly shows a missing end and excludes that interval. A pre-collection shift says idle was not collected.
3. **Owner:** a company summary and employee table show matching metrics. An unmonitored employee has dashes, not fabricated zero idle. The threshold setting is below the comparison.
4. **Phone:** the same panels stack vertically; the dense comparison table scrolls inside its container rather than widening the page.
5. **Notice:** version 2 states the threshold, signals, formulas, privacy limits, separate Away classification, no deduction and no automatic clock-out. Its full wording is included as `monitoring-notice-v2.md`.

Earlier Preview checks showed idle tracking as **not switched on** for the Owner and a team member at desktop and phone sizes. Later checks were stopped after discovering the Owner's active shift, as disclosed above.

## Known limitations and still-unverified work

- **No isolated hosted end-to-end browser → authenticated server function → database exercise was completed.** The SQL and calculation tests are isolated; sample screenshots are static component renders, not proof of clickable controls or timer delivery through a hosted isolated backend.
- Actual 3-minute browser timer delivery, multi-tab/multi-device coordination, offline retries and phone sleep/background behavior remain to be exercised end-to-end on an isolated backend. No permanent real-employee fixtures were created to test them.
- Browser signals are **self-reported**, not independently verified proof of work or inactivity. “Confirmed idle” means recorded intervals with a known end, not certified non-work.
- Browser timers can be throttled or suspended. Starts delayed beyond the accepted five-minute window are not backdated artificially; unreported time remains unknown. Short hidden-tab visits remain transient and are not persisted as Away duration.
- Reports contain no idle data before collection began. In a mixed historical report, calculated active and idle percentage cover only monitored shift time; coverage is explicitly shown. They do not certify historical active hours.
- An open interval shows only the duration through its last confirmation. After five minutes without confirmation it is incomplete; a missing end is never manufactured. Flagged intervals have no editing/approval resolution workflow in this candidate.
- Very busy months can hit the existing 400-personal/2,000-company per-read limits. Truncated reports warn that totals are incomplete. Lifetime company reads span calendar months but still inherit those per-month limits.
- The candidate does not add a compensation/payroll engine, alter pay, change retention policy or repair unrelated staff-code enforcement issues.

## Approval boundary

Review the complete migration, notice, screenshots and logs before authorizing production application. Production migration and publishing are **separate approvals**. This candidate is ready for review, not yet certified for production release; the hosted isolated end-to-end checks above remain open.
