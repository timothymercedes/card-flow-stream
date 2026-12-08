# Release candidate rules

- Recently Sold reads only through a reviewed definer projection returning approved public fields; public code never queries order tables, so buyer and payment details cannot leak.
- Database release candidates rehearse on the structure-only snapshot in release-candidates/security-order-addresses via their own run.sh; this keeps checks faithful to live columns without touching the shared database.
- Rehearsals that call notify_user must seed notification_preferences and the notifications validation trigger, as staff-timesheets-v3/run.sh does; without them no notice is attempted and a refused notification type passes unnoticed.
- A candidate that replaces live functions compares the rehearsal's copies with hashes read from the live database (as staff-timesheets-v4-idle/run.sh does), so the rollback is proven to restore what is really running.
- master-platform/run.sh rehearses schema 01-11 in order with races.sh and then proves rollback.sql; acceptance functions lock items in a fixed order before the offer row, because the opposite order deadlocked under simultaneous answers.
- Vault offers are paid through one ordinary unpaid order linked by orders.vault_offer_id (never a parallel settlement), so tax, shipping, commission and disputes stay on existing paths; locks go order, items by id, then offer.
- Offer amounts, counters and outcomes change only inside reviewed functions; a browser may only decline, and every step is written to the permanent offer_history by triggers, so no screen can skip the record.
- Vault privacy (01) must not be applied before every member-run read of Vault values goes through readOwnVault. Trade value privacy (11) leaves browsers only the descriptive trade_items columns; the value snapshot stays server-only, so no screen can compute a trade comparison.
- offer-security-patch stays standalone; production recovery only revokes entry points and preserves guards/records, while full rollback is explicitly rehearsal-only, because reopening known vulnerable permissions is not safe recovery.
- Break Wheel draws use stream-first locks, verified paid slots, immutable snapshots and request ids; viewers read only the current-audience projection, so retries and animations cannot decide winners or leak order data.
- A patch part that needs a marker of trusted origin uses a register table browsers cannot write (as giveaway_prize_orders does for the order rule), never a setting or a column the caller supplies.
- Browser guards decide by current_user (anon/authenticated are refused, definer functions and the service role pass); never by client-settable settings, so existing reviewed functions keep working unchanged.
- Browser-created offers last only 1, 2, 6, 12 or 24 hours and the database stamps the expiry; no candidate may add another length, because the owner fixed these five.
- master-platform/rollback.sql is rehearsal-only and refuses to run when records exist; the production undo is recovery.sql, which only revokes entry points and disables triggers (reversed by recovery-undo.sql) and is proven by row fingerprints, because customer activity and money records must never be deleted.
