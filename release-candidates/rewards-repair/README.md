# Rewards repair (P2-18) — prepared, NOT applied

Audit of the live rewards on Dec 9 2026 (read only) found, and `run.sh` reproduces:

1. Every package scan is refused: the shipment-achievement trigger reads a `scan_type` column that `shipping_scans` does not have. 0 scans exist live.
2. Every bidding streak save is refused: the combo trigger reads `current_streak`, the table has `combo_count`. 0 rows live.
3. No achievement can be earned: `unlock_achievement` calls a 4-argument `award_xp` that does not exist. 0 of 22 achievements earned by anyone.
4. Three of four quests have nothing recording them (Show up, Catch a show, Pull of the week); 0 quest progress rows live. Bid, win, sale, trade, follow, story, streak and level achievements have no trigger.

`schema.sql` corrects 1–3 and wires 4 with two internal steps browsers cannot call. It changes no XP amount, quest target, achievement, level rule or crate rule, and grants nothing for past activity. Every reward trigger swallows its own failure, so a reward can never block a bid, scan, follow, story, trade, login or payment. Only really paid, non-giveaway orders count, once.

- `run.sh`: 64 checks on a throwaway database (live hashes, the three faults, 53 scenarios, simultaneous logins/payments, switch-off, rollback and reapply). Output in `rehearsal-output.txt`.
- `recovery.sql` / `recovery-undo.sql`: production switch-off; disables the six new triggers, deletes nothing, keeps scans working.
- `rollback.sql`: rehearsal only; it would bring the scan fault back.
- Limits: other order triggers are disabled in the rehearsal (the reward trigger alone is under test there); achievements are permanent and are not taken back on refund; Daily Crate and cosmetics were read, not changed; owned titles, frames and themes still cannot be worn anywhere.
