# staff-case-alerts — APPLIED LIVE Dec 31 2026 as migration 0310 (Owner instruction of 11:43 UTC)

Ties every staff bell notice about a member's request for help (cancellation or return) or an overdue shipment /
unpaid refund case to its case: one notice per Owner/Administrator per open case, removed from every staff bell when
the case is resolved, and queued once for a phone alert that the server sends through the ordinary push sender
(each person's push choice, system-notice choice and quiet hours apply; nothing is sent from a preview or test copy).
Normal paid orders and ordinary payment failures never alert staff.

- Rehearsal: `bash run.sh` (throwaway local Postgres, 39 checks + switch-off). It first proves the four notice steps
  it builds on match the live copies (live-hashes.txt).
- Switch off: `recovery.sql` (keeps every record; bell notices keep working, phone alerts and clearing stop).
- Notices written before 0310 are not tied to a case and are not cleared automatically.
