# Release candidate rules

- Recently Sold reads only through a reviewed definer projection returning approved public fields; public code never queries order tables, so buyer and payment details cannot leak.
- Database release candidates rehearse on the structure-only snapshot in release-candidates/security-order-addresses via their own run.sh; this keeps checks faithful to live columns without touching the shared database.
- Rehearsals that call notify_user must seed notification_preferences and the notifications validation trigger, as staff-timesheets-v3/run.sh does; without them no notice is attempted and a refused notification type passes unnoticed.
- A candidate that replaces live functions compares the rehearsal's copies with hashes read from the live database (as staff-timesheets-v4-idle/run.sh does), so the rollback is proven to restore what is really running.
- master-platform/run.sh rehearses schema 01-08 in order with races.sh and then proves rollback.sql; acceptance functions lock items in a fixed order before the offer row, because the opposite order deadlocked under simultaneous answers.
