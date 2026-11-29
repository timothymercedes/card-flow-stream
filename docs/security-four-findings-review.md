# Four scan findings (Nov 29 2026) — migration 0078

| Finding | Root cause | Fix |
| --- | --- | --- |
| Award themselves arena experience | `awardCompanionXp` server function accepted a caller-chosen amount; `unlock_achievement(uuid,text)` was executable by anon/authenticated; browser helper `awardXp` | Endpoint and helper removed; companion XP only inside battle/challenge/set handlers; mission claim reserved (unique row) before payout; 0078 revokes `unlock_achievement`, `award_xp`, `grant_user_xp` and INSERT/UPDATE on `arena_companions`, `reward_claims`, `user_rewards` from clients |
| Reuse sold cards for rewards | `vault_cards` update policy granted every column; only a 0077 trigger guarded sale state | 0078 replaces table UPDATE with column grants excluding `is_sold`, `status`, `sold_at`, `sold_stream_id`, `user_id`, `is_demo`, `listed_listing_id`; policy adds WITH CHECK; trigger kept; settlement (SECURITY DEFINER) unchanged |
| Claim unearned rewards | `claim_reward` granted any active reward with no eligibility | `claim_reward` now requires the single-use trusted flag set by service-only `claim_reward_for` and atomically flips only a `ready_to_claim`/`unlocked` row; `claimReward` re-derives set/milestone completion from unsold cards before the service-only progress call |
| Unpublished catalog | Scanner cited `bazaarComingSoon.functions.ts` (already deleted in `ca3cdd4d`) | File stays deleted; the admin preview now checks `is_bazaar_admin` and reads through caller RLS instead of the admin client |

Isolated check: `scripts/security/0078/run.sh` (throwaway local Postgres; must run as a non-root OS user). No rows were changed by 0078.
Known gameplay note: PvE battles still grant small XP per battle with no daily cap (unchanged behaviour).
