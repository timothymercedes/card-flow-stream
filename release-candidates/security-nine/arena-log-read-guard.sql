-- UNAPPLIED permission candidate. Preserve stored historical logs, but never expose their private power values directly.
REVOKE SELECT ON public.arena_battles FROM PUBLIC,anon,authenticated;
REVOKE SELECT (log) ON public.arena_battles FROM PUBLIC,anon,authenticated;
GRANT SELECT (id,challenger_id,opponent_id,challenger_companion_id,opponent_companion_id,winner_companion_id,status,season_id,created_at,battle_type,difficulty)
  ON public.arena_battles TO authenticated;
GRANT SELECT ON public.arena_battles TO service_role;
-- Owner-scoped history uses the safe columns; authenticated getBattleReplay rechecks both parties and returns sanitized rounds.