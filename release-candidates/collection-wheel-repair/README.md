# Collection Reward Wheel repair — prepared, NOT applied (needs its own owner approval)

Same fault as the Daily Crate, found by scanning every database step for a result column reused bare against a table
column: `spin_collection_wheel` returns `reward_slug` and uses `ON CONFLICT (user_id, reward_slug)`, so a spin that
lands on a slot with a collectible prize (title, frame, badge, trophy, community, featured) fails with
`column reference "reward_slug" is ambiguous` and the whole spin, credits and XP included, is undone. No spin exists live.

`schema.sql` changes exactly one clause (named constraint in ON CONFLICT). Slots, weights, credits, XP, the
one-spin-per-completed-set rule and the draw are untouched (owner-only value settings are not changed).

18 checks in `rehearsal-output.txt`: live hash, one-clause diff, fault reproduced, 300 fixed-seed spins equal to an
independent copy of the rule, credits/XP/collection totals equal to the slots landed on, repeat and simultaneous spins
grant once, incomplete set and visitor refused, rollback (rehearsal-only) and reapply.

The scan's only other hit is the old `bump_quest_progress`, which no member can execute and nothing calls since 0158.
