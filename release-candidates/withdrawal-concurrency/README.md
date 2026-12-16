# Seller withdrawal concurrency repair

Status: applied in the Critical Launch Readiness draft only (migration 0201). NOT applied to the app; accepting the draft applies it.
Owner approval for the repair: Dec 12 2026. Applying to the app remains a separate decision.

The fault (reproduced, before-output.txt): the insert rule compared each request with the available balance but never
subtracted requests still in progress and took no lock. Two $50.00 requests against $50.00 were both accepted; eight
simultaneous $40.00 requests against $50.00 were all accepted ($320.00 in progress).

The repair (schema.sql): one per-seller lock inside the insert rule itself (so every caller is covered), in-progress
amounts subtracted, retry keys, a single claim, completion that takes the amount from orders in the same step,
failure release, reversal, immutable records, server-only entry points. No policy value changed.

Proof (race.py, after-output.txt): 53 checks with real parallel requests on the draft's isolated data.

Known before applying to the app:
- The app has one withdrawal recorded as "processing" with no transfer. After the repair it counts as in progress and
  reserves its amount for that seller until it is completed or failed. Decide its outcome first.
- No step in the app sends a withdrawal to a seller's bank or calls claim/complete/fail/reverse; those are ready for it.
  A sender must use the withdrawal id as the provider idempotency key and call claim_payout before sending.
- local-pickup-protection and shipping-shortfall-recovery (not applied) also replace assert_payout_within_available_balance;
  whichever is applied later must carry the lock and the in-progress subtraction from this package.
- rollback.sql restores the earlier steps (reopening the gap) and removes no record.
