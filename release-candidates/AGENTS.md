# Release candidate rules

- Recently Sold reads only through a reviewed definer projection returning approved public fields; public code never queries order tables, so buyer and payment details cannot leak.
- Database release candidates rehearse on the structure-only snapshot in release-candidates/security-order-addresses via their own run.sh; this keeps checks faithful to live columns without touching the shared database.
- Rehearsals that call notify_user must seed notification_preferences and the notifications validation trigger, as staff-timesheets-v3/run.sh does; without them no notice is attempted and a refused notification type passes unnoticed.
- A candidate that replaces live functions compares the rehearsal's copies with hashes read from the live database (as staff-timesheets-v4-idle/run.sh does), so the rollback is proven to restore what is really running.
- master-platform/run.sh rehearses schema 01-11 in order with races.sh and then proves rollback.sql; acceptance functions lock items in a fixed order before the offer row, because the opposite order deadlocked under simultaneous answers.
- Vault offers are paid through one ordinary unpaid order linked by orders.vault_offer_id (never a parallel settlement), so tax, shipping, commission and disputes stay on existing paths; locks go order, items by id, then offer.
- Offer amounts, counters and outcomes change only inside reviewed functions; a browser may only decline, and every step is written to the permanent offer_history by triggers, so no screen can skip the record.
- Vault privacy (01) must not be applied before every member-run read of Vault values goes through readOwnVault. Trade value privacy (11) leaves browsers only the descriptive trade_items columns; the value snapshot stays server-only, so no screen can compute a trade comparison.
